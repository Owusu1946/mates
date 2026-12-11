import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import {
  activityFor,
  checkDiff,
  coderPrompt,
  compareWithBaseline,
  detectChecks,
  INSTALL_INPUTS,
  INSTALL_STAMP,
  installFallback,
  installStamp,
  installUpToDate,
  opencodeEngine,
  opencodeServeArgs,
  setupSteps,
  type CodeCheck,
  type CodeItem,
  type CodeNote,
  type Engine,
  type RepoChecks,
  type Settled,
} from "@muse-clone/code-core";
import { PROJECT_FILE, projectChecks, readProjectConfig } from "@muse-clone/code-templates";
import { coderMode, gitAuthEnv, safeBranch, worktreeFolder } from "../CodeRepos.logic.ts";
import { addWorktree, checkpoint, git, removeWorktree, stagedChange } from "./git.ts";
import { run, stopTree } from "./proc.ts";

/** What the API sends to start a run here (apps/api/src/code-device.ts, `DeviceRunStart`). */
export type RunStart = {
  runId: string;
  repo: string;
  baseBranch: string;
  branch: string;
  task: string;
  model: string;
  key: string;
  token: string;
  author: { name: string; email: string };
  permissionMode?: string;
};

export type HostPaths = { repoPath: string; worktreesRoot: string; opencode: string };

/** A frame for the device link (apps/api/src/pc/pc-link.logic.ts, `code`). */
export type CodeFrame = {
  type: "code";
  runId: string;
  items?: CodeItem[];
  activity?: string;
  status?: "cloning" | "coding" | "checking" | "pushing";
  checks?: CodeCheck[];
  outcome?:
    | { kind: "pushed"; onBranch: boolean; stat: string; coderNotes: string; checks: CodeCheck[]; notes: CodeNote[]; outOfTime: boolean; failing: boolean }
    | { kind: "saved"; stat: string; coderNotes: string; checks: CodeCheck[]; notes: CodeNote[] }
    | { kind: "failed"; error: string; notes: CodeNote[] }
    | { kind: "cancelled" };
};

// The cloud's budgets (apps/api/src/code-runs.ts), so a run takes as long wherever it happens.
const FIX_ROUNDS = 3;
const RUN_BUDGET_MS = 50 * 60_000;
const ROUND_MIN_MS = 8 * 60_000;
const TURN_MAX_MS = 30 * 60_000;
const WRAP_UP_MS = 3 * 60_000;
const QUIET_MS = 15 * 60_000;
const MODEL_RETRIES = 3;
const FLUSH_MS = 500;
const LOCKFILES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"];

class Cancelled extends Error {}
/** A failure whose message is safe to show you as-is. */
class RunFailure extends Error {}

/** How to install and check: the project's own `.mates/project.json`, else package.json. */
function setupFor(folder: string): RepoChecks | null {
  const read = (name: string) => {
    try {
      return readFileSync(join(folder, name), "utf8");
    } catch {
      return null;
    }
  };
  const config = readProjectConfig(read(PROJECT_FILE));
  if (config) {
    const setup = config.scripts.filter((script) => script.runOnWorktreeCreate).map((script) => script.command);
    return { manager: "npm", install: setup.join(" && ") || "true", checks: projectChecks(config).map((script) => ({ name: script.icon === "test" ? "test" : script.name.toLowerCase(), command: script.command })) };
  }
  return detectChecks(read("package.json"), readdirSync(folder));
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("No free port."))));
    });
  });

/** opencode in server mode in the worktree, behind a password only this run knows. */
async function startCoder(opencode: string, folder: string, start: { task: string; model: string; key: string; permissionMode?: string }) {
  const port = await freePort();
  const password = randomBytes(24).toString("base64url");
  const child: ChildProcess = spawn(opencode, opencodeServeArgs(port), {
    cwd: folder,
    env: { ...process.env, OPENROUTER_API_KEY: start.key, OPENCODE_SERVER_PASSWORD: password, OPENCODE_CONFIG_CONTENT: JSON.stringify({ autoupdate: false, share: "disabled" }) },
    windowsHide: true,
    detached: process.platform !== "win32",
  });
  // A coder that can't start fails the run below, not the whole host.
  child.on("error", () => {});
  const engine = opencodeEngine({ baseUrl: `http://127.0.0.1:${port}`, password, directory: folder }, { providerID: "openrouter", modelID: start.model });
  try {
    await engine.ready(120_000);
  } catch {
    await stopTree(child);
    throw new RunFailure("The coder couldn’t start on this computer.");
  }
  // Headless and in its own worktree, as in the cloud; asking modes come with the approval UI.
  await engine.openSession({ title: start.task.slice(0, 80), permissionMode: coderMode(start.permissionMode) });
  return { child, engine };
}

/** Sends rows and progress, coalesced: the latest version of each row, every FLUSH_MS. */
/** A check's result is a line, not a step of its own: "pnpm lint passed". */
const RESULT_LINE = / (passed|failed)$/;
const setupTitle = (text: string) => (text === "Checking the project before changing it" ? "Checking the project first" : text);

function reporter(runId: string, send: (frame: CodeFrame) => void, folder: string) {
  let items = new Map<string, CodeItem>();
  let activity: string | undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    if (!items.size && !activity) return;
    send({ type: "code", runId, ...(items.size ? { items: [...items.values()] } : {}), ...(activity ? { activity } : {}) });
    items = new Map();
    activity = undefined;
  };
  // Until the coder starts, each line is a step of the run's setup in its timeline, as in the
  // cloud (apps/api code-runs.ts `setupLog`): the run shows what it's doing from the first second.
  let setupOpen = true;
  let count = 0;
  const steps = setupSteps((batch) => {
    for (const item of batch) items.set(item.id, item);
    flush();
  });
  const closeSetup = (failed: boolean) => {
    if (setupOpen) steps.end(failed);
    setupOpen = false;
  };
  return {
    item(item: CodeItem) {
      items.set(item.id, item);
      activity = activityFor(item, folder) ?? activity;
      timer ??= setTimeout(flush, FLUSH_MS);
    },
    line(text: string) {
      flush();
      send({ type: "code", runId, activity: text });
      if (setupOpen && !RESULT_LINE.test(text)) steps.begin(String(++count), setupTitle(text));
    },
    /** The coder has started: its own steps take over. */
    setupDone: () => closeSetup(false),
    setupFailed: () => closeSetup(true),
    flush,
  };
}

/** Turns on a ready engine, as the cloud's `driveCoder` does (apps/api/src/code-session.ts). */
async function coderTurns(engine: Engine, out: ReturnType<typeof reporter>) {
  const stop = new AbortController();
  const events = await engine.subscribe(stop.signal);
  let heard = Date.now();
  let said = new Map<string, string>();
  let waiting: ((settled: Settled) => void) | null = null;
  const settle = (settled: Settled) => {
    const resolve = waiting;
    waiting = null;
    resolve?.(settled);
  };
  void (async () => {
    try {
      for await (const mapped of events) {
        heard = Date.now();
        for (const item of mapped.items) {
          out.item(item);
          if (item.type === "assistant_message") said.set(item.id, item.text);
        }
        if (mapped.retry && mapped.retry.attempt >= MODEL_RETRIES) {
          await engine.interrupt().catch(() => undefined);
          settle({ status: "failed", error: `The coding model keeps failing${mapped.retry.message ? `: ${mapped.retry.message}` : ""}.` });
        }
        if (mapped.settled) settle(mapped.settled);
      }
    } catch {
      if (!stop.signal.aborted) settle({ status: "failed", error: "Lost touch with the coder." });
    }
  })();
  return {
    async turn(prompt: string, timeoutMs: number) {
      said = new Map();
      heard = Date.now();
      const settled = new Promise<Settled>((resolve) => (waiting = resolve));
      await engine.startTurn(prompt);
      const deadline = Date.now() + timeoutMs;
      const watchdog = setInterval(() => {
        if (Date.now() - heard > QUIET_MS) void engine.interrupt().catch(() => undefined).then(() => settle({ status: "failed", error: "The coder stopped responding for 15 minutes." }));
        else if (Date.now() > deadline) void engine.interrupt().catch(() => undefined).then(() => settle({ status: "failed", error: "The coder ran out of time." }));
      }, 5_000);
      try {
        const result = await settled;
        out.flush();
        if (result.status === "interrupted") throw new Cancelled();
        if (result.status === "failed") throw new RunFailure(`${result.error ?? "The coder stopped."}`.replace(/([^.!?])$/, "$1."));
        return [...said.values()].join("\n");
      } finally {
        clearInterval(watchdog);
      }
    },
    close() {
      stop.abort();
      settle({ status: "interrupted" });
    },
  };
}

async function runChecks(folder: string, checks: RepoChecks["checks"], out: ReturnType<typeof reporter>, timeoutMs: number, signal: AbortSignal): Promise<CodeCheck[]> {
  const results: CodeCheck[] = [];
  for (const check of checks) {
    out.line(`Running ${check.command}`);
    const { code, output } = await run(check.command, { cwd: folder, timeoutMs, signal });
    out.line(`${check.command} ${code === 0 ? "passed" : "failed"}`);
    results.push({ name: check.name, command: check.command, passed: code === 0, output: output.slice(-3_000) });
  }
  return results;
}

/** What a run needs to work wherever its files are: a worktree of a repo, or your folder. */
type Job = { runId: string; task: string; model: string; key: string; author: { name: string; email: string } };
/** The coder a run started, so whoever started the run stops it, whatever happens. */
type Coder = { child: ChildProcess; engine: Engine };
/** `starting` is a coder on its way up (it starts while dependencies install); `coder` once it's up. */
type Session = { coder?: Coder; starting?: Promise<Coder>; turns?: Awaited<ReturnType<typeof coderTurns>> };

const NO_AUTHOR = { name: "Mates", email: "mates@users.noreply.github.com" };

/** A file's text, or null when it isn't there. */
const readText = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

/**
 * The middle of every run, the cloud's steps (apps/api/src/code-runs.ts): install, learn which
 * checks already fail, then the coder with fix rounds, a checkpoint after each turn when `folder` is
 * in git.
 */
async function work(job: Job, folder: string, inGit: boolean, opencode: string, session: Session, out: ReturnType<typeof reporter>, send: (frame: CodeFrame) => void, signal: AbortSignal, live: { engine?: Engine }) {
  const startedAt = Date.now();
  const left = () => RUN_BUDGET_MS - (Date.now() - startedAt);
  const notes: CodeNote[] = [];
  const check = () => {
    if (signal.aborted) throw new Cancelled();
  };
  // The coder starts while dependencies install: it doesn't need them to start, only to work.
  const starting = startCoder(opencode, folder, job);
  starting.catch(() => undefined);
  session.starting = starting;
  const found = setupFor(folder);
  let checks = found?.checks ?? [];
  let baseline: CodeCheck[] | null = null;
  let installFailed = false;
  if (found) {
    // Skipped when the package files are as they were at the last install (its stamp in node_modules).
    const stamp = installStamp(Object.fromEntries(INSTALL_INPUTS.map((name) => [name, readText(join(folder, name))])));
    let installed = installUpToDate(found.manager, readText(join(folder, INSTALL_STAMP)), stamp);
    if (installed) out.line("Dependencies are up to date");
    else {
      out.line(`Installing dependencies with ${found.manager}`);
      // An install can write a lockfile the project never had; that's not part of the change.
      const lockfiles = LOCKFILES.filter((name) => existsSync(join(folder, name)));
      installed = (await run(found.install, { cwd: folder, timeoutMs: 15 * 60_000, signal })).code === 0;
      if (!installed) {
        out.line("Install failed; retrying without the frozen lockfile");
        installed = (await run(installFallback(found.manager), { cwd: folder, timeoutMs: 15 * 60_000, signal })).code === 0;
        if (inGit) await git(folder, ["checkout", "--", "."]).catch(() => undefined);
      }
      for (const name of LOCKFILES) if (!lockfiles.includes(name)) rmSync(join(folder, name), { force: true });
      if (installed) {
        try {
          writeFileSync(join(folder, INSTALL_STAMP), stamp);
        } catch {
          // No node_modules to keep it in: the next run installs again, as before.
        }
      }
    }
    check();
    if (!installed) {
      installFailed = true;
      checks = [];
      notes.push({ kind: "install_failed", text: "Dependencies didn’t install, so checks were skipped." });
    } else if (checks.length) {
      out.line("Checking the project before changing it");
      baseline = await runChecks(folder, checks, out, 15 * 60_000, signal);
    }
  }
  const rules =
    ["AGENTS.md", "CLAUDE.md", "CONTRIBUTING.md"]
      .map((name) => {
        try {
          return readFileSync(join(folder, name), "utf8");
        } catch {
          return null;
        }
      })
      .find((text) => text !== null) ?? null;

  out.line("Starting the coder");
  session.coder = await starting;
  out.setupDone();
  live.engine = session.coder.engine;
  session.turns = await coderTurns(session.coder.engine, out);
  check();

  let failures: CodeCheck[] = [];
  let alreadyFailing: CodeCheck[] = [];
  let results: CodeCheck[] = [];
  let coderNotes = "";
  let outOfTime = false;
  for (let round = 0; round <= FIX_ROUNDS; round++) {
    if (round && left() < ROUND_MIN_MS) {
      outOfTime = true;
      break;
    }
    send({ type: "code", runId: job.runId, status: "coding", ...(round ? { activity: `Fixing ${failures.map((item) => item.name).join(", ")} (try ${round} of ${FIX_ROUNDS})` } : {}) });
    const brief = { task: job.task, rules, checks, failures, installFailed };
    coderNotes = await session.turns.turn(coderPrompt(round ? { ...brief, continued: true } : brief), Math.max(60_000, Math.min(TURN_MAX_MS, left() - WRAP_UP_MS)));
    if (inGit) await checkpoint(folder, `refs/mates/checkpoints/${job.runId}/${round + 1}`, job.author).catch(() => undefined);
    check();
    if (!checks.length) break;
    send({ type: "code", runId: job.runId, status: "checking" });
    results = await runChecks(folder, checks, out, Math.max(60_000, Math.min(15 * 60_000, left() - 60_000)), signal);
    send({ type: "code", runId: job.runId, checks: results });
    ({ failures, alreadyFailing } = compareWithBaseline(results, baseline));
    check();
    if (!failures.length) break;
    if (left() < WRAP_UP_MS) {
      outOfTime = true;
      break;
    }
  }
  if (alreadyFailing.length) notes.push({ kind: "already_failing", text: `Already failing before this change: ${alreadyFailing.map((item) => `\`${item.command}\``).join(", ")}.` });
  if (failures.length) notes.push({ kind: "still_failing", text: `Still failing: ${failures.map((item) => `\`${item.command}\``).join(", ")}.` });
  if (outOfTime) notes.push({ kind: "out_of_time", text: "The run ran out of time, so this is what was ready." });
  return { coderNotes, results, failures, outOfTime, notes };
}

/** How a run that didn't finish is reported: stopped, or failed with the reason and what it left. */
function reportFailure(runId: string, error: unknown, signal: AbortSignal, notes: CodeNote[], untouched: string, send: (frame: CodeFrame) => void) {
  if (error instanceof Cancelled || signal.aborted) return send({ type: "code", runId, outcome: { kind: "cancelled" } });
  const message = error instanceof RunFailure ? error.message : `Something went wrong on this computer: ${error instanceof Error ? error.message.slice(0, 200) : "unknown"}.`;
  send({ type: "code", runId, outcome: { kind: "failed", error: message.endsWith(untouched) ? message : `${message} ${untouched}`, notes } });
}

async function endSession(session: Session, live: { engine?: Engine }) {
  session.turns?.close();
  // A coder still starting when the run stopped is stopped too, once it's up: never left running.
  const coder = session.coder ?? (await session.starting?.catch(() => null));
  if (coder) await stopTree(coder.child);
  live.engine = undefined;
}

/**
 * A run in a GitHub repo, start to finish. Never throws: how it ended is reported, and the worktree
 * is removed (the branch is pushed; checkpoints stay as hidden refs in your repo).
 */
export async function runHere(start: RunStart, paths: HostPaths, send: (frame: CodeFrame) => void, signal: AbortSignal, live: { engine?: Engine }) {
  const folder = worktreeFolder(paths.worktreesRoot, start.repo, start.runId);
  const out = reporter(start.runId, send, folder);
  const auth = gitAuthEnv(start.token);
  const session: Session = {};
  let notes: CodeNote[] = [];
  let worktree = false;
  try {
    if (!safeBranch(start.branch) || !safeBranch(start.baseBranch)) throw new RunFailure("That branch name isn’t one git takes.");
    send({ type: "code", runId: start.runId, status: "cloning" });
    out.line(`Making a worktree of ${start.repo}`);
    const { onBranch, start: base } = await addWorktree(paths.repoPath, folder, start.branch, start.baseBranch, auth);
    worktree = true;
    await checkpoint(folder, `refs/mates/checkpoints/${start.runId}/0`, start.author);
    if (signal.aborted) throw new Cancelled();
    const done = await work(start, folder, true, paths.opencode, session, out, send, signal, live);
    notes = done.notes;

    send({ type: "code", runId: start.runId, status: "pushing" });
    const change = await stagedChange(folder, base);
    if (!change.files.length && !(await git(folder, ["log", "--oneline", `${base}..HEAD`]))) throw new RunFailure("The coder finished without changing anything. Try describing the change in more detail.");
    const guard = checkDiff(change.files, change.patch);
    if (guard.blocked) throw new RunFailure(guard.blocked);
    for (const warning of guard.warnings) notes.push({ kind: "warning", text: warning });

    const identity = ["-c", `user.name=${start.author.name}`, "-c", `user.email=${start.author.email}`];
    const title = start.task.split(/\n|(?<=[.!?])\s/)[0]!.trim().replace(/[.!?]+$/, "").slice(0, 72);
    await git(folder, [...identity, "commit", "-q", "--allow-empty-message", "-m", title, "-m", start.task]).catch(() => undefined);
    out.line(`Pushing ${start.branch}`);
    await git(folder, ["push", "origin", `HEAD:refs/heads/${start.branch}`], auth, 300_000).catch(() => {
      throw new RunFailure("GitHub rejected the push. The branch may be protected or the bot lost access.");
    });
    const stat = await git(folder, ["diff", "--stat", `${base}..HEAD`]);
    out.flush();
    send({ type: "code", runId: start.runId, outcome: { kind: "pushed", onBranch, stat, coderNotes: done.coderNotes.slice(0, 20_000), checks: done.results, notes, outOfTime: done.outOfTime, failing: done.failures.length > 0 } });
  } catch (error) {
    out.setupFailed();
    out.flush();
    reportFailure(start.runId, error, signal, notes, "Nothing was pushed.", send);
  } finally {
    await endSession(session, live);
    if (worktree) await removeWorktree(paths.repoPath, folder, start.branch);
  }
}

/** What the API sends to start a run in a folder project (apps/api/src/code-device.ts). */
export type FolderStart = { kind: "folder"; runId: string; projectId: string; name: string; task: string; model: string; key: string; permissionMode?: string };

/**
 * A run in a folder you added, in the folder itself (T3 Code's "current checkout"): the change is
 * there when it's done, as if you'd made it, with nothing committed or pushed. In a git repo it's
 * checkpointed first, so what it changed can be told apart from what you had.
 */
export async function runInFolder(start: FolderStart, folder: string, opencode: string, send: (frame: CodeFrame) => void, signal: AbortSignal, live: { engine?: Engine }) {
  const edited = new Set<string>();
  // Without git, what changed is what the coder edited.
  const watch = (frame: CodeFrame) => {
    for (const item of frame.items ?? []) if (item.type === "file_change" && item.status === "completed") edited.add(item.fileName);
    send(frame);
  };
  const out = reporter(start.runId, watch, folder);
  const session: Session = {};
  const job = { ...start, author: NO_AUTHOR };
  let notes: CodeNote[] = [];
  try {
    send({ type: "code", runId: start.runId, status: "cloning" });
    out.line(`Opening ${start.name}`);
    const hasHead = await git(folder, ["rev-parse", "--verify", "-q", "HEAD"]).then(() => true, () => false);
    const before = hasHead ? await checkpoint(folder, `refs/mates/checkpoints/${start.runId}/0`, NO_AUTHOR).catch(() => null) : null;
    if (signal.aborted) throw new Cancelled();
    const done = await work(job, folder, before !== null, opencode, session, out, watch, signal, live);
    notes = done.notes;
    send({ type: "code", runId: start.runId, status: "pushing" });
    const after = before ? await checkpoint(folder, `refs/mates/checkpoints/${start.runId}/after`, NO_AUTHOR).catch(() => null) : null;
    const root = `${folder.replaceAll("\\", "/").replace(/\/$/, "")}/`;
    const stat = before && after ? await git(folder, ["diff", "--stat", before, after]) : [...edited].map((file) => file.replaceAll("\\", "/").replace(root, "")).join("\n");
    if (!stat.trim()) throw new RunFailure("The coder finished without changing anything. Try describing the change in more detail.");
    out.flush();
    send({ type: "code", runId: start.runId, outcome: { kind: "saved", stat, coderNotes: done.coderNotes.slice(0, 20_000), checks: done.results, notes } });
  } catch (error) {
    out.setupFailed();
    out.flush();
    reportFailure(start.runId, error, signal, notes, "What it changed so far is still in the folder.", send);
  } finally {
    await endSession(session, live);
  }
}
