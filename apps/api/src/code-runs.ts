import { summarise } from "./code-summary.js";
import { randomUUID } from "node:crypto";
import { tasks } from "@trigger.dev/sdk";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { assertPushable, branchName, checkDiff, coderPrompt, compareWithBaseline, detectChecks, INSTALL_INPUTS, INSTALL_STAMP, installFallback, installStamp, installUpToDate, pullRequestBody, pullRequestUpdate, resolveRepo, setupSteps, type CodeItem, type RepoChecks } from "@muse-clone/code-core";
import { CoderFailure, seqAt, startCoder, writeItems, writeRequest, type Coder, type CoderInput } from "./code-session.js";
import { cancelOnDevice, codeDeviceFor, startOnDevice } from "./code-device.js";
import { PROJECT_FILE, projectChecks, readProjectConfig, scaffold, templateById } from "@muse-clone/code-templates";
import { attachComputer, bootComputer, computerConfigured, gitAuthEnv, PROJECTS_ROOT, type Computer } from "./computer.js";
import { getDb } from "./db/client.js";
import { chatMessages, chats, codeCheckBaselines, codeProjects, codeRuns, type CodeActivity, type CodeCheck, type CodeNote, type CodeRunStatus } from "./db/schema.js";
import { pushReturnTripToUser } from "./delivery.js";
import { liveAddress } from "./code-sites.js";
import { botIdentity, githubConfigured, listRepos, openPullRequest, repoToken } from "./github.js";
import type { WorkflowCard } from "./integrations.js";
import { CODE_MODEL } from "./models.js";
import { createRunKey, deleteRunKey, runKeyUsage, type RunKey } from "./openrouter-keys.js";
import type { MeterContext } from "./usage/openrouter.js";
import { assertUsage, remainingBudget, userPlan } from "./usage/gate.js";
import { canCode } from "./usage/plans.js";
import { perMinute } from "./usage/prices.js";
import { recordUsage, usdToMicros } from "./usage/record.js";
import { syncRunActivitySoon } from "./code-activity.js";
import { snapshotProject } from "./code-files.js";

export type CodeRun = typeof codeRuns.$inferSelect;
const ACTIVE: CodeRunStatus[] = ["queued", "cloning", "coding", "checking", "pushing"];
const FIX_ROUNDS = 3;
const ACTIVITY_LINES = 40;

export const RUN_BUDGET_MS = 50 * 60_000;
const ROUND_MIN_MS = 8 * 60_000;
const TURN_MAX_MS = 30 * 60_000;
const WRAP_UP_MS = 3 * 60_000;
const STALE_MS = 65 * 60_000;
const SANDBOX_MAX_SECONDS = 60 * 60;
const DIFF_BYTES = 2_000_000;

class Cancelled extends Error {}
class RunFailure extends Error {}

export const shipCodeTool = {
  type: "function" as const,
  function: {
    name: "cooper_ship_code",
    description:
      "Build, fix or change code in one of the user's GitHub repositories on the mates' computer: clones it, writes the change, runs the repo's checks, pushes a branch and opens a pull request authored by the mates' bot. Returns at once; the work continues in the background. Use for any request to code, fix, ship or open a PR. To add to the pull request the mates already opened from this chat for the same repo (\"also…\", \"fix that…\"), set same_pr to true.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        repo: { type: "string", description: "The repository as the user named it: owner/name, a GitHub URL, or just the name." },
        task: { type: "string", description: "The full change to make, with every detail the user gave. Written for an engineer who can't ask questions." },
        base_branch: { type: "string", description: "Branch to start from and open the PR against. Omit for the repo's default branch." },
        same_pr: { type: "boolean", description: "True to push to the latest pull request from this chat for this repo instead of opening a new one." },
        branch: { type: "string", description: "A short branch name: the kind of change, a slash, then 2-5 key words, e.g. \"fix/login redirect\" or \"docs/readme install steps\". Kinds: feat, fix, docs, refactor, test, chore, perf." },
      },
      required: ["repo", "task"],
    },
  },
};

export const codingAvailable = () => githubConfigured() && computerConfigured();

export function codeCard(run: CodeRun): WorkflowCard {
  const running = ACTIVE.includes(run.status);
  return {
    kind: "code",
    phase: running ? "running" : run.status === "done" ? "done" : "error",
    label: run.status === "done" ? (run.projectId ? `Saved to ${run.repo}` : run.draft ? `Opened draft PR #${run.prNumber}` : `Opened PR #${run.prNumber}`) : running ? "Working on it" : run.status === "cancelled" ? "Stopped" : "Couldn’t finish",
    code: {
      runId: run.id,
      repo: run.repo,
      ...(run.projectId ? { projectId: run.projectId } : {}),
      place: run.deviceId ? "computer" : "cloud",
      branch: run.branch,
      status: run.status,
      checks: run.checks,
      activity: run.activity,
      ...(run.prNumber && run.prUrl ? { pr: { number: run.prNumber, url: run.prUrl, title: run.summary?.split("\n")[0] ?? run.task.slice(0, 72), draft: run.draft } } : {}),
      ...(run.notes?.length ? { notes: run.notes } : {}),
      ...(run.error ? { error: run.error } : {}),
    },
  };
}

export async function startCodeRun(userId: string, chatId: string | null, raw: { repo?: unknown; task?: unknown; base_branch?: unknown; same_pr?: unknown; branch?: unknown }) {
  if (!canCode(await userPlan(userId)))
    return { error: "Coding runs come with the Pro and Max plans.", upgrade: true, next: "Say briefly that the mates' computer (writing code and opening pull requests) comes with Pro and Max, and that they can upgrade in Settings > Plan & usage. Don't do the coding another way." };
  await assertUsage(userId, "code-runs");
  if (!codingAvailable()) return { error: "The mates' computer isn’t set up on this server yet." };
  const task = typeof raw.task === "string" ? raw.task.trim() : "";
  if (!task) return { error: "Say what to build or change." };
  const repos = await listRepos(userId);
  if (!repos.length) return { error: "GitHub isn’t connected yet. A Connect GitHub card is shown to the user; once they connect, they'll tap Continue.", needsGitHub: true };
  const match = resolveRepo(String(raw.repo ?? ""), repos.map((repo) => repo.fullName));
  if ("candidates" in match)
    return match.candidates.length
      ? { error: `Which repository? ${match.candidates.join(", ")}.` }
      : { error: "The mates’ bot can’t reach that repository. A Connect GitHub card is shown so the user can give it access; once they do, they'll tap Continue.", needsGitHub: true };
  const repo = repos.find((item) => item.fullName === match.repo)!;
  const base = typeof raw.base_branch === "string" ? raw.base_branch.trim() : "";
  if (base && (!/^[A-Za-z0-9._\/-]{1,100}$/.test(base) || base.includes("..") || base.startsWith("-"))) return { error: `“${base}” isn’t a valid branch name.` };

  const [previous] = raw.same_pr === true && chatId
    ? await getDb()
        .select()
        .from(codeRuns)
        .where(and(eq(codeRuns.clerkUserId, userId), eq(codeRuns.chatId, chatId), eq(codeRuns.repo, repo.fullName), eq(codeRuns.status, "done")))
        .orderBy(desc(codeRuns.createdAt))
        .limit(1)
    : [];
  const id = randomUUID();
  const values = {
    id,
    clerkUserId: userId,
    chatId,
    installationId: repo.installationId,
    repo: repo.fullName,
    baseBranch: previous?.baseBranch ?? (base || repo.defaultBranch),
    branch: previous ? previous.branch : branchName(task, id, raw.branch),
    task,
  };
  const [run] = await getDb().insert(codeRuns).values(values).onConflictDoNothing().returning();
  if (!run) return { error: "The mates are still working on that branch. Wait for the current run to finish, then ask again." };
  await writeRequest(run);
  // Your own computer first, when the repo is linked there and it's on; the cloud otherwise.
  const deviceId = await codeDeviceFor(userId, run.repo).catch(() => null);
  if (deviceId && (await startOnDevice(run, deviceId, await codeRunCap(userId)))) {
    return { started: true, runId: run.id, repo: run.repo, branch: run.branch, place: "device" as const, card: codeCard({ ...run, deviceId, status: "cloning" }) };
  }
  await tasks.trigger("cooper-code", { runId: run.id }, { concurrencyKey: userId, idempotencyKey: `code_${run.id}` });
  return { started: true, runId: run.id, repo: run.repo, branch: run.branch, card: codeCard(run) };
}

/** A run as a list shows it (the desktop's sidebar): what it is, where it runs, and where it stands. */
export type CodeRunRow = { id: string; title: string; repo: string; projectId: string | null; branch: string; status: CodeRunStatus; place: "computer" | "cloud"; permissionMode: CodeRun["permissionMode"]; pr: number | null; undone: boolean; createdAt: string; updatedAt: string };

export const runRow = (run: CodeRun): CodeRunRow => ({
  id: run.id,
  title: titleOf(run.task),
  repo: run.repo,
  projectId: run.projectId,
  branch: run.branch,
  status: run.status,
  place: run.deviceId ? "computer" : "cloud",
  permissionMode: run.permissionMode,
  pr: run.prNumber,
  undone: Boolean(run.undoneAt),
  createdAt: run.createdAt.toISOString(),
  updatedAt: run.updatedAt.toISOString(),
});

/** Your most recent runs, newest first. */
export async function listCodeRuns(userId: string, limit = 50) {
  const rows = await getDb().select().from(codeRuns).where(eq(codeRuns.clerkUserId, userId)).orderBy(desc(codeRuns.createdAt)).limit(limit);
  return rows.map(runRow);
}

export async function ownedCodeRun(userId: string, id: string) {
  const [run] = await getDb().select().from(codeRuns).where(and(eq(codeRuns.id, id), eq(codeRuns.clerkUserId, userId)));
  return run ?? null;
}

export async function cancelCodeRun(userId: string, id: string) {
  const [owned] = await getDb().select({ id: codeRuns.id, clerkUserId: codeRuns.clerkUserId, deviceId: codeRuns.deviceId }).from(codeRuns).where(and(eq(codeRuns.id, id), eq(codeRuns.clerkUserId, userId)));
  // A run on your computer stops there; it reports back once it has.
  if (owned?.deviceId) await cancelOnDevice(owned);
  const [run] = await getDb()
    .update(codeRuns)
    .set({ cancelRequested: true, updatedAt: new Date() })
    .where(and(eq(codeRuns.id, id), eq(codeRuns.clerkUserId, userId), inArray(codeRuns.status, ACTIVE)))
    .returning();
  return run ?? null;
}


export type RunStore = {
  load(id: string): Promise<CodeRun | null>;
  update(id: string, values: Partial<CodeRun>): Promise<unknown>;
  cancelRequested(id: string): Promise<boolean>;
  baseline(repo: string, sha: string): Promise<CodeCheck[] | null>;
  saveBaseline(repo: string, sha: string, results: CodeCheck[]): Promise<unknown>;
  project(id: string): Promise<CodeProject | null>;
  markScaffolded(id: string): Promise<unknown>;
};

export type CodeProject = typeof codeProjects.$inferSelect;

export type RunDeps = {
  store: RunStore;
  /** Keeps a project's files after its run, for browsing and download (code-files.ts). Optional, for tests. */
  snapshot?(computer: Computer, info: { projectId: string; runId: string | null; commit: string | null }): Promise<void>;
  /** Writes items to the run's timeline: here, the setup's steps. Optional, so tests can leave it out. */
  writeItems?(runId: string, rows: { item: CodeItem; seq: number }[]): Promise<void>;
  boot(runId: string, project?: { id: string; slug: string }): Promise<Computer>;
  startCoder(computer: Computer, input: CoderInput): Promise<Coder>;
  github: { repoToken: typeof repoToken; botIdentity: typeof botIdentity; openPullRequest: typeof openPullRequest };
  keys: { create(runId: string, limitUsd: number): Promise<RunKey>; usage(key: RunKey | null): Promise<number | null>; remove(key: RunKey | null): Promise<void> };
  cap(userId: string): Promise<number>;
  summarise(task: string, diffStat: string, coderNotes: string, meter: MeterContext): Promise<string>;
  requesterName(userId: string): Promise<string>;
  record: typeof recordUsage;
  announce(id: string): Promise<void>;
  now(): number;
};

const dbStore: RunStore = {
  load: async (id) => (await getDb().select().from(codeRuns).where(eq(codeRuns.id, id)))[0] ?? null,
  update: async (id, values) => {
    await getDb().update(codeRuns).set({ ...values, updatedAt: new Date() }).where(eq(codeRuns.id, id));
    // A new status is what a build's Live Activity shows first (code-activity.ts).
    if (values.status) syncRunActivitySoon(id, true);
  },
  cancelRequested: async (id) => !!(await getDb().select({ cancel: codeRuns.cancelRequested }).from(codeRuns).where(eq(codeRuns.id, id)))[0]?.cancel,
  baseline: async (repo, sha) => (await getDb().select({ results: codeCheckBaselines.results }).from(codeCheckBaselines).where(and(eq(codeCheckBaselines.repo, repo), eq(codeCheckBaselines.sha, sha))))[0]?.results ?? null,
  saveBaseline: (repo, sha, results) => getDb().insert(codeCheckBaselines).values({ repo, sha, results }).onConflictDoNothing(),
  project: async (id) => (await getDb().select().from(codeProjects).where(eq(codeProjects.id, id)))[0] ?? null,
  markScaffolded: (id) => getDb().update(codeProjects).set({ scaffolded: true, updatedAt: new Date() }).where(eq(codeProjects.id, id)),
};

export const realDeps = (): RunDeps => ({
  store: dbStore,
  snapshot: snapshotProject,
  writeItems,
  boot: (runId, project) => bootComputer(runId, { project }),
  startCoder,
  github: { repoToken, botIdentity, openPullRequest },
  keys: { create: createRunKey, usage: runKeyUsage, remove: deleteRunKey },
  cap: codeRunCap,
  summarise,
  requesterName,
  record: recordUsage,
  announce,
  now: () => Date.now(),
});

function activityLog(id: string, store: RunStore) {
  let lines: CodeActivity[] = [];
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const write = async () => {
    timer = null;
    if (!dirty) return;
    dirty = false;
    await store.update(id, { activity: lines }).catch(() => undefined);
  };
  return {
    add(text: string) {
      if (lines.at(-1)?.text === text) return;
      lines = [...lines, { at: new Date().toISOString(), text }].slice(-ACTIVITY_LINES);
      dirty = true;
      timer ??= setTimeout(() => void write(), 1_500);
    },
    async flush() {
      if (timer) clearTimeout(timer);
      await write();
    },
  };
}
type ActivityLog = ReturnType<typeof activityLog>;

/** A check's result is a line, not a step of its own: "npm test passed". */
const RESULT_LINE = / (passed|failed)$/;
/** The setup's own words, made plain where they read like the machine's. */
const setupTitle = (text: string) => (text === "Checking the project before changing it" ? "Checking the project first" : text);

/**
 * Until the coder starts, each line of the run's log is a step of its setup in the timeline too
 * (code-core `setupSteps`), so the run shows what it's doing from the first second. Writes go in
 * order, one after the other, so a step's finish never lands before its start.
 */
export function setupLog(run: Pick<CodeRun, "id" | "createdAt">, log: ActivityLog, deps: Pick<RunDeps, "writeItems">) {
  let queue = Promise.resolve();
  let count = 0;
  let open = true;
  const steps = setupSteps((items) => {
    const write = deps.writeItems;
    if (!write) return;
    const rows = items.map((item) => ({ item, seq: seqAt(run.createdAt) }));
    queue = queue.then(() => write(run.id, rows)).catch(() => undefined);
  });
  return {
    log: {
      ...log,
      add(text: string) {
        log.add(text);
        if (open && !RESULT_LINE.test(text)) steps.begin(String(++count), setupTitle(text));
      },
    } satisfies ActivityLog,
    /** The coder has started: its own steps take over. */
    done() {
      if (open) steps.end();
      open = false;
    },
    failed() {
      if (open) steps.end(true);
      open = false;
    },
  };
}

function watchCancel(id: string, computer: () => Computer | null, signal: AbortSignal, store: RunStore) {
  let cancelled = false;
  const stop = async () => {
    if (cancelled) return;
    cancelled = true;
    await computer()?.shutdown();
  };
  signal.addEventListener("abort", () => void stop(), { once: true });
  const timer = setInterval(async () => {
    if (await store.cancelRequested(id).catch(() => false)) await stop();
  }, 4_000);
  return {
    check: () => {
      if (cancelled) throw new Cancelled();
    },
    get cancelled() {
      return cancelled;
    },
    dispose: () => clearInterval(timer),
  };
}

export function titleOf(task: string) {
  const first = task.split(/\n|(?<=[.!?])\s/)[0]!.trim().replace(/[.!?]+$/, "");
  const title = first.length > 72 ? `${first.slice(0, 71).trimEnd()}…` : first;
  return title.charAt(0).toUpperCase() + title.slice(1);
}


async function runChecks(computer: Computer, checks: RepoChecks["checks"], log: ActivityLog, timeoutMs: number): Promise<CodeCheck[]> {
  const one = async (check: RepoChecks["checks"][number]): Promise<CodeCheck> => {
    log.add(`Running ${check.command}`);
    const { code, output } = await computer.run(check.command, { timeoutMs });
    log.add(`${check.command} ${code === 0 ? "passed" : "failed"}`);
    return { name: check.name, command: check.command, passed: code === 0, output: output.slice(-3_000) };
  };
  const first = await Promise.all(checks.filter((check) => check.name !== "test").map(one));
  const tests = await Promise.all(checks.filter((check) => check.name === "test").map(one));
  const byName = new Map([...first, ...tests].map((result) => [result.name, result]));
  return checks.map((check) => byName.get(check.name)!);
}

export async function codeRunCap(userId: string) {
  const usual = Number(process.env.CODE_RUN_LIMIT_USD ?? 3);
  const left = await remainingBudget(userId);
  return left === null ? usual : Math.max(0.05, Math.min(usual, left / 1_000_000));
}

type Git = { env: Record<string, string>; secrets: string[] };

async function prepareRepo(computer: Computer, run: CodeRun, git: Git, log: ActivityLog, identity: { name: string; email: string }) {
  const remote = `https://github.com/${run.repo}.git`;
  log.add(`Cloning ${run.repo}`);
  const existing = await computer.run(`git ls-remote --heads ${remote} ${run.branch}`, { ...git, cwd: "/work" });
  const onBranch = existing.code === 0 && existing.output.includes(`refs/heads/${run.branch}`);
  const clone = await computer.run(`git clone --depth 50 --branch ${onBranch ? run.branch : run.baseBranch} ${remote} ${computer.workdir}`, { ...git, cwd: "/work" });
  if (clone.code !== 0) throw new RunFailure(`Couldn’t clone ${run.repo}. Check the bot still has access to it.`);
  // A depth-limited clone holds only one branch: fetch the base so `origin/<base>` exists.
  if (onBranch) await computer.run(`git fetch --depth 50 origin ${run.baseBranch}:refs/remotes/origin/${run.baseBranch}`, git);
  else await computer.run(`git checkout -b ${run.branch}`);
  await computer.run(`git config user.name "${identity.name}" && git config user.email "${identity.email}"`);
  const start = (await computer.run("git rev-parse HEAD")).output.trim();
  return { onBranch, start };
}

/** Who a project's own commits are by: it has no GitHub repo, so no bot account. */
const PROJECT_AUTHOR = { name: "Mates", email: "mates@users.noreply.github.com" };

/**
 * A project's files, on its own volume: laid down from its template on the first run (T3 Code's
 * new project, with a first commit), found where they were on every run after.
 */
async function prepareProject(computer: Computer, project: CodeProject, log: ActivityLog, deps: RunDeps) {
  const exists = (await computer.run(`test -d '${project.slug}/.git'`, { cwd: PROJECTS_ROOT })).code === 0;
  if (!exists) {
    const template = templateById(project.template) ?? templateById("blank")!;
    log.add(`Starting ${project.name} from the ${template.name} template`);
    await computer.run(`mkdir -p '${project.slug}'`, { cwd: PROJECTS_ROOT });
    const steps = scaffold(template, { name: project.name, author: PROJECT_AUTHOR });
    for (const command of steps.commands) {
      const result = await computer.run(command, { timeoutMs: 10 * 60_000 });
      if (result.code !== 0) throw new RunFailure(`The ${template.name} template didn’t start: ${result.output.trim().split("\n").at(-1)?.slice(0, 200) ?? "no output"}.`);
    }
    for (const [path, content] of Object.entries(steps.files)) await computer.writeFile(`${computer.workdir}/${path}`, content);
    for (const command of steps.commit) await computer.run(command);
    await deps.store.markScaffolded(project.id);
  }
  await computer.run(`git config user.name "${PROJECT_AUTHOR.name}" && git config user.email "${PROJECT_AUTHOR.email}"`);
  return { start: (await computer.run("git rev-parse HEAD")).output.trim() };
}

/**
 * How to install and check the work: the project's own `.mates/project.json` when it has one (its
 * setup scripts, then its test and lint scripts, as T3 Code runs `t3.json`), else package.json.
 */
async function projectSetup(computer: Computer): Promise<RepoChecks | null> {
  const config = readProjectConfig(await computer.readFile(`${computer.workdir}/${PROJECT_FILE}`));
  if (config) {
    const setup = config.scripts.filter((script) => script.runOnWorktreeCreate).map((script) => script.command);
    return { manager: "npm", install: setup.join(" && ") || "true", checks: projectChecks(config).map((script) => ({ name: script.icon === "test" ? "test" : script.name.toLowerCase(), command: script.command })) };
  }
  const files = (await computer.run("ls -A")).output.split("\n").map((line) => line.trim());
  return detectChecks(await computer.readFile(`${computer.workdir}/package.json`), files);
}

/** A project's checks are cached by project, so two people's projects never share results. */
const baselineKey = (run: Pick<CodeRun, "projectId" | "repo">) => (run.projectId ? `project:${run.projectId}` : run.repo);

/**
 * Installs what the project needs, unless the last install was from the same package files (its
 * stamp in node_modules says so: a project's node_modules lives on its volume). The checks the
 * project has are found here but run after the change (`checkBaseline` only when one fails), so
 * the coder starts sooner; a baseline already cached for this commit is used as it is.
 */
async function installAndFindChecks(computer: Computer, run: CodeRun, start: string, log: ActivityLog, deps: RunDeps, notes: CodeNote[]) {
  const found = await projectSetup(computer);
  const rules = (await computer.readFile(`${computer.workdir}/AGENTS.md`)) ?? (await computer.readFile(`${computer.workdir}/CLAUDE.md`)) ?? (await computer.readFile(`${computer.workdir}/CONTRIBUTING.md`));
  if (!found) return { checks: [] as RepoChecks["checks"], baseline: null, installFailed: false, rules };
  const inputs = Object.fromEntries(await Promise.all(INSTALL_INPUTS.map(async (name) => [name, await computer.readFile(`${computer.workdir}/${name}`)] as const)));
  const stamp = installStamp(inputs);
  const recorded = await computer.readFile(`${computer.workdir}/${INSTALL_STAMP}`);
  let installed = installUpToDate(found.manager, recorded, stamp);
  if (installed) log.add("Dependencies are up to date");
  else {
    log.add(`Installing dependencies with ${found.manager}`);
    installed = (await computer.run(found.install, { timeoutMs: 15 * 60_000 })).code === 0;
    if (!installed) {
      log.add("Install failed; retrying without the frozen lockfile");
      installed = (await computer.run(installFallback(found.manager), { timeoutMs: 15 * 60_000 })).code === 0;
      await computer.run("git checkout -- . && git clean -fdq -e node_modules");
    }
    if (installed) await computer.writeFile(`${computer.workdir}/${INSTALL_STAMP}`, stamp).catch(() => undefined);
  }
  if (!installed) {
    notes.push({ kind: "install_failed", text: "Dependencies didn’t install, so checks were skipped." });
    log.add("Dependencies didn’t install; skipping checks");
    return { checks: [], baseline: null, installFailed: true, rules };
  }
  if (!found.checks.length) return { checks: [], baseline: null, installFailed: false, rules };
  const baseline = start ? await deps.store.baseline(baselineKey(run), start).catch(() => null) : null;
  return { checks: found.checks, baseline, installFailed: false, rules };
}

/**
 * How the checks did before the change, asked only when one fails after it: the change is set
 * aside (stashed, node_modules left alone), the checks run on the project as it was, and the change
 * comes back. The sandbox is thrown away after the run, so nothing of yours is ever at risk here.
 */
export async function checkBaseline(computer: Computer, checks: RepoChecks["checks"], log: ActivityLog, timeoutMs: number): Promise<CodeCheck[] | null> {
  const changed = (await computer.run("git status --porcelain -- . ':!node_modules'")).output.trim().length > 0;
  const before = (await computer.run("git rev-parse -q --verify refs/stash")).output.trim();
  if (changed) await computer.run("git stash push -u -q -- . ':!node_modules'");
  const after = (await computer.run("git rev-parse -q --verify refs/stash")).output.trim();
  const stashed = changed && after !== "" && after !== before;
  // Couldn't set the change aside: checking now would measure the change, and hide what it broke.
  if (changed && !stashed) return null;
  try {
    log.add("Checking whether that failed before the change");
    return await runChecks(computer, checks, log, timeoutMs);
  } finally {
    if (stashed && (await computer.run("git stash pop -q")).code !== 0) throw new RunFailure("The change couldn’t be put back after checking the project. Nothing was pushed.");
  }
}

async function guardDiff(computer: Computer, start: string) {
  await computer.run("git add -A");
  await computer.run(`git diff --cached --no-color ${start} | head -c ${DIFF_BYTES} > /work/change.patch`);
  await computer.run(`git diff --cached --name-only ${start} | while IFS= read -r f; do if [ -f "$f" ]; then echo "$(stat -c%s "$f") $f"; else echo "0 $f"; fi; done > /work/change.files`);
  const listed = (await computer.readFile("/work/change.files")) ?? "";
  const files = listed.split("\n").filter(Boolean).map((line) => {
    const space = line.indexOf(" ");
    return { bytes: Number(line.slice(0, space)) || 0, path: line.slice(space + 1) };
  });
  return checkDiff(files, (await computer.readFile("/work/change.patch")) ?? "");
}

export async function executeCodeRun(id: string, signal: AbortSignal, deps: RunDeps = realDeps()) {
  const run = await deps.store.load(id);
  if (!run || run.status !== "queued") return;
  const startedAt = deps.now();
  const left = () => RUN_BUDGET_MS - (deps.now() - startedAt);
  const update = (values: Partial<CodeRun>) => deps.store.update(id, values);
  let computer: Computer | null = null;
  let coder: Coder | null = null;
  let coderStarting: Promise<Coder> | null = null;
  let runKey: RunKey | null = null;
  let bootedAt: number | null = null;
  const cancel = watchCancel(id, () => computer, signal, deps.store);
  const setupItems = setupLog(run, activityLog(id, deps.store), deps);
  const log = setupItems.log;
  const notes: CodeNote[] = [];
  const project = run.projectId ? await deps.store.project(run.projectId) : null;
  // What a failure leaves: a repo run pushes nothing; a project goes back to its last saved state.
  const untouched = project ? "Nothing was changed." : "Nothing was pushed.";
  try {
    if (run.projectId && !project) throw new RunFailure("That project was deleted.");
    const token = project ? null : await deps.github.repoToken(run.installationId!, run.repo);
    const git = token ? { env: gitAuthEnv(token), secrets: [token] } : null;
    runKey = await deps.keys.create(id, await deps.cap(run.clerkUserId));
    if (runKey.hash) await update({ runKeyHash: runKey.hash });

    await update({ status: "cloning" });
    log.add("Starting the computer");
    computer = await deps.boot(id, project ? { id: project.id, slug: project.slug } : undefined);
    bootedAt = deps.now();
    await update({ sandboxId: computer.id });
    cancel.check();

    const { onBranch, start } = project ? { onBranch: false, ...(await prepareProject(computer, project, log, deps)) } : await prepareRepo(computer, run, git!, log, await deps.github.botIdentity());
    cancel.check();
    // The coder starts while dependencies install: it doesn't need them to start, only to work.
    const key = runKey.key;
    coderStarting = deps.startCoder(computer, { run, key, log, onLive: (engineUrl, engineSession) => update({ engineUrl, engineSession }) });
    coderStarting.catch(() => undefined);
    const setup = await installAndFindChecks(computer, run, start, log, deps, notes);
    if (setup.installFailed) await update({ installFailed: true });
    cancel.check();

    log.add("Starting the coder");
    coder = await coderStarting;
    setupItems.done();
    cancel.check();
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
      await update({ status: "coding" });
      if (round) log.add(`Fixing ${failures.map((check) => check.name).join(", ")} (try ${round} of ${FIX_ROUNDS})`);
      const brief = { task: run.task, rules: setup.rules, checks: setup.checks, failures, installFailed: setup.installFailed };
      const turnMs = Math.max(60_000, Math.min(TURN_MAX_MS, left() - WRAP_UP_MS));
      // A fix round is a later turn in the same session, which still holds what the coder read.
      coderNotes = await coder.turn(coderPrompt(round ? { ...brief, continued: true } : brief), turnMs);
      cancel.check();
      if (!setup.checks.length) break;
      await update({ status: "checking" });
      results = await runChecks(computer, setup.checks, log, Math.max(60_000, Math.min(15 * 60_000, left() - 60_000)));
      await update({ checks: results });
      // Something failed: did it before the change? Asked once, then cached for this commit.
      if (!setup.baseline && results.some((check) => !check.passed)) {
        setup.baseline = await checkBaseline(computer, setup.checks, log, Math.max(60_000, Math.min(15 * 60_000, left() - WRAP_UP_MS)));
        if (setup.baseline && start) await deps.store.saveBaseline(baselineKey(run), start, setup.baseline).catch(() => undefined);
      }
      ({ failures, alreadyFailing } = compareWithBaseline(results, setup.baseline));
      cancel.check();
      if (!failures.length) break;
      if (left() < WRAP_UP_MS) {
        outOfTime = true;
        break;
      }
    }
    if (alreadyFailing.length) notes.push({ kind: "already_failing", text: `Already failing before this change: ${alreadyFailing.map((check) => `\`${check.command}\``).join(", ")}.` });
    if (failures.length) notes.push({ kind: "still_failing", text: `Still failing: ${failures.map((check) => `\`${check.command}\``).join(", ")}.` });
    if (outOfTime) notes.push({ kind: "out_of_time", text: "The run ran out of time, so this is what was ready." });

    const changed = await computer.run("git status --porcelain");
    const ahead = await computer.run(`git log --oneline ${start}..HEAD`);
    if (!changed.output.trim() && !ahead.output.trim()) throw new RunFailure("The coder finished without changing anything. Try describing the change in more detail.");

    await update({ status: "pushing" });
    if (!project) assertPushable(run.branch, run.baseBranch);
    const guard = await guardDiff(computer, start);
    if (guard.blocked) throw new RunFailure(guard.blocked);
    for (const warning of guard.warnings) notes.push({ kind: "warning", text: warning });
    const title = titleOf(run.task);
    await computer.writeFile("/work/commit.txt", `${title}\n\n${run.task}`);
    await computer.run("git diff --cached --quiet || git commit -q -F /work/commit.txt");

    if (project) {
      // A project's change is saved where it lives: a commit on its main, flushed to its volume.
      log.add(`Saving to ${project.name}`);
      const saved = await computer.run(`sync ${PROJECTS_ROOT}`);
      if (saved.code !== 0) throw new RunFailure("The project’s files couldn’t be saved.");
      const stat = (await computer.run(`git diff --stat ${start}..HEAD`)).output;
      const summary = await deps.summarise(run.task, stat, coderNotes, { userId: run.clerkUserId, source: "code", ref: run.id });
      // Where it started and ended, so it can be undone (code-undo.ts).
      const end = (await computer.run("git rev-parse HEAD")).output.trim();
      // Its files as they now are, to browse and download without a computer started.
      await deps.snapshot?.(computer, { projectId: project.id, runId: run.id, commit: end }).catch(() => undefined);
      await log.flush();
      await update({ status: "done", notes, summary: `${title}\n${summary}`, startCommit: start, endCommit: end });
      return;
    }
    log.add(`Pushing ${run.branch}`);
    const pushed = await computer.run(`git push origin HEAD:refs/heads/${run.branch}`, git!);
    if (pushed.code !== 0) throw new RunFailure("GitHub rejected the push. The branch may be protected or the bot lost access.");

    const stat = (await computer.run(`git diff --stat ${start}..HEAD`)).output;
    log.add(onBranch ? "Updating the pull request" : "Opening the pull request");
    const { pr, summary } = await publishPullRequest(run, { token: token!, stat, coderNotes, checks: results, notes, onBranch, draft: failures.length > 0 || outOfTime }, deps);
    log.add(`${pr.created ? "Opened" : "Updated"} ${pr.draft ? "draft " : ""}PR #${pr.number}`);
    await log.flush();
    await update({ status: "done", prNumber: pr.number, prUrl: pr.url, draft: pr.draft, notes, summary: `${titleOf(run.task)}\n${summary}` });
  } catch (error) {
    const stopped = cancel.cancelled || error instanceof Cancelled;
    setupItems.failed();
    // A project keeps only finished work: back to its last commit, flushed to its volume.
    if (project && computer && !stopped) await computer.run(`git reset -q --hard && git clean -fdq -e node_modules && sync ${PROJECTS_ROOT}`).catch(() => undefined);
    await update({
      status: stopped ? "cancelled" : "failed",
      notes,
      error: stopped ? null : error instanceof RunFailure ? error.message.replace("Nothing was pushed.", untouched) : error instanceof CoderFailure ? `${error.message} ${untouched}` : `Something went wrong on the computer. ${untouched}`,
    });
    if (!stopped && !(error instanceof RunFailure) && !(error instanceof CoderFailure)) console.error("code_run_failed", { id, error: error instanceof Error ? error.message : String(error) });
  } finally {
    // A coder still starting when the run stopped is closed too, once it's up.
    await (coder ?? (await coderStarting?.catch(() => null)))?.close().catch(() => undefined);
    await log.flush();
    cancel.dispose();
    await computer?.shutdown();
    // The coder is gone with its sandbox: nothing can reach it any more.
    await update({ engineUrl: null, engineSession: null }).catch(() => undefined);
    await settleRun(deps, run, runKey, bootedAt === null ? null : Math.round((deps.now() - bootedAt) / 1000));
    await deps.announce(id).catch(() => undefined);
  }
}

/**
 * Opens or updates a run's pull request as the mates' bot, with a summary of the change: the last
 * step wherever the run happened (the cloud, or your computer, which pushes and reports back).
 */
export async function publishPullRequest(
  run: CodeRun,
  input: { token: string; stat: string; coderNotes: string; checks: CodeCheck[]; notes: CodeNote[]; onBranch: boolean; draft: boolean },
  deps: Pick<RunDeps, "summarise" | "github" | "requesterName" | "now">,
) {
  const title = titleOf(run.task);
  const summary = await deps.summarise(run.task, input.stat, input.coderNotes, { userId: run.clerkUserId, source: "code", ref: run.id });
  const pr = await deps.github.openPullRequest(input.token, {
    repo: run.repo,
    head: run.branch,
    base: run.baseBranch,
    title,
    body: pullRequestBody({ task: run.task, summary, checks: input.checks, requester: await deps.requesterName(run.clerkUserId), notes: input.notes }),
    draft: input.draft,
    ...(input.onBranch ? { update: pullRequestUpdate({ task: run.task, summary, checks: input.checks, notes: input.notes, at: new Date(deps.now()) }), comment: `Pushed an update: ${title}${input.draft ? " (some checks still fail)" : ""}.` } : {}),
  });
  return { pr, summary };
}

export async function settleRun(deps: Pick<RunDeps, "keys" | "store" | "record">, run: Pick<CodeRun, "id" | "clerkUserId">, runKey: RunKey | null, sandboxSeconds: number | null, estimated = true) {
  const cost = await deps.keys.usage(runKey);
  if (cost !== null) await deps.store.update(run.id, { costUsd: cost }).catch(() => undefined);
  if (cost !== null) await deps.record({ userId: run.clerkUserId, source: "code", provider: "openrouter", model: CODE_MODEL, ref: run.id, costMicros: usdToMicros(cost), key: `code:${run.id}:model` });
  if (sandboxSeconds !== null)
    await deps.record({ userId: run.clerkUserId, source: "code", provider: "modal", ref: run.id, seconds: sandboxSeconds, costMicros: perMinute("SANDBOX_MINUTE", sandboxSeconds), estimated, key: `code:${run.id}:sandbox` });
  await deps.keys.remove(runKey);
}

async function requesterName(userId: string) {
  try {
    const { createClerkClient } = await import("@clerk/backend");
    const user = await createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY! }).users.getUser(userId);
    return user.fullName || user.username || "a Mates user";
  } catch {
    return "a Mates user";
  }
}

/**
 * What the mate says in the chat when a run ends: one plain sentence on what was done and where,
 * and anything that needs you. The run's line under it names the files and the time, and the run
 * itself keeps the details, so the chat isn't a developer's report.
 */
/** `liveSite`: where the project's site is published, so a change to it can be offered live. */
export function wrapUp(run: Pick<CodeRun, "status" | "repo" | "projectId" | "summary" | "notes" | "error" | "draft" | "prNumber" | "task">, liveSite: string | null = null) {
  if (run.status !== "done") return `I couldn’t finish the change in ${run.repo}.${run.error ? ` ${run.error}` : ""}`;
  const attention = run.notes?.find((note) => note.kind === "still_failing" || note.kind === "out_of_time")?.text;
  const needs = attention ? ` One thing needs you: ${attention}` : "";
  // The summary is the change's title, then bullets; the first bullet says what changed, plainly.
  const lines = run.summary?.split("\n") ?? [];
  const bullet = lines.slice(1).find((line) => /^\s*[-*]\s+\S/.test(line))?.replace(/^\s*[-*]\s+/, "");
  const what = (bullet ?? lines[0]?.trim() ?? titleOf(run.task)).replace(/[.!]+$/, "");
  if (run.projectId) return `Done: ${what}. It’s saved in **${run.repo}**.${needs}${liveSite ? ` Want me to publish this update to ${liveSite}?` : ""}`;
  return `Done: ${what}. I opened **${run.draft ? "draft " : ""}PR #${run.prNumber}** in ${run.repo} for you to review.${run.draft ? needs : ""}`;
}

export async function announce(id: string) {
  const [run] = await getDb().select().from(codeRuns).where(eq(codeRuns.id, id));
  if (!run || run.status === "cancelled") return;
  const repoName = run.projectId ? run.repo : run.repo.split("/")[1];
  const text = wrapUp(run, run.projectId && run.status === "done" ? await liveAddress(run.projectId).catch(() => null) : null);
  if (run.chatId) {
    const [latest] = await getDb().select({ id: chatMessages.id }).from(chatMessages).where(eq(chatMessages.chatId, run.chatId)).orderBy(desc(chatMessages.createdAt)).limit(1);
    const messageId = `code_${run.id}`;
    await getDb().batch([
      getDb()
        .insert(chatMessages)
        .values({
          chatId: run.chatId,
          id: messageId,
          parentId: latest?.id ?? null,
          message: {
            id: messageId,
            role: "assistant",
            createdAt: new Date().toISOString(),
            content: [
              { type: "tool-call", toolCallId: `code_result_${run.id}`, toolName: "cooper_workflow", args: {}, argsText: "{}", result: codeCard(run) },
              { type: "text", text },
            ],
            status: { type: "complete", reason: "stop" },
            metadata: { custom: { codeRunId: run.id } },
          },
        })
        .onConflictDoNothing(),
      getDb().update(chats).set({ updatedAt: new Date() }).where(eq(chats.id, run.chatId)),
    ]);
    await dbStore.update(id, { messageId });
  }
  await pushReturnTripToUser({ userId: run.clerkUserId, chatId: run.chatId, sourceKey: `code:${run.id}:${run.status}`,
    title: run.status !== "done" ? `Couldn’t finish in ${repoName}` : run.projectId ? `${run.repo} is updated` : run.draft ? `Draft PR #${run.prNumber} needs attention` : `PR #${run.prNumber} is ready`,
    body: run.status !== "done" ? (run.error ?? "Open Mates for details.") : run.projectId ? (run.summary?.split("\n")[0] ?? "The mates saved the change.") : `The mates ${run.draft ? "opened a draft" : "opened a"} pull request in ${run.repo}.`,
    data: { url: run.prUrl ?? undefined, chatId: run.chatId ?? undefined, codeRunId: run.id, messageId: run.chatId ? `code_${run.id}` : undefined },
  }).catch(() => undefined);
}

export async function recoverStalledCodeRuns(deps: Pick<RunDeps, "keys" | "store" | "record"> = realDeps()) {
  const stale = new Date(Date.now() - STALE_MS);
  const rows = await getDb()
    .update(codeRuns)
    .set({ status: "failed", error: "The computer stopped unexpectedly. Nothing more was pushed.", updatedAt: new Date() })
    .where(and(inArray(codeRuns.status, ACTIVE), lt(codeRuns.updatedAt, stale)))
    .returning();
  for (const row of rows) {
    if (row.sandboxId) await attachComputer(row.sandboxId).then((computer) => computer.shutdown()).catch(() => undefined);
    const seconds = row.sandboxId ? Math.min(SANDBOX_MAX_SECONDS, Math.max(0, Math.round((Date.now() - row.createdAt.getTime()) / 1000))) : null;
    await settleRun(deps, row, row.runKeyHash ? { key: "", hash: row.runKeyHash } : null, seconds).catch(() => undefined);
    await announce(row.id).catch(() => undefined);
  }
}
