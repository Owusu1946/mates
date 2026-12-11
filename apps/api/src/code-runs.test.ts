import { describe, expect, it, vi } from "vitest";
import { INSTALL_STAMP, installStamp } from "@muse-clone/code-core";
import { checkBaseline, codeCard, executeCodeRun, runRow, setupLog, wrapUp, type CodeRun, type RunDeps } from "./code-runs.js";
import { CoderFailure } from "./code-session.js";
import type { CommandResult, Computer } from "./computer.js";
import type { CodeCheck } from "./db/schema.js";

vi.mock("@trigger.dev/sdk", () => ({ tasks: { trigger: vi.fn() } }));

const WORKDIR = "/work/repo";
type Rule = [RegExp, CommandResult | ((command: string) => CommandResult)];

function harness(options: {
  run?: Partial<CodeRun>;
  rules?: Rule[];
  checks?: Record<string, boolean[]>;
  baseline?: CodeCheck[] | null;
  packageJson?: string | null;
  patch?: string;
  files?: string;
  coderTurnMs?: number;
  /** The coder fails with this, instead of finishing its turn. */
  coderFails?: string;
  onBoot?: () => void;
  /** A project run: the project, and whether its files already exist on its volume. */
  project?: { template: string; exists: boolean };
} = {}) {
  const run = {
    id: "00000000-0000-0000-0000-000000000001",
    clerkUserId: "user_1",
    chatId: null,
    installationId: 1,
    repo: "owner/app",
    baseBranch: "main",
    branch: "mates/add-thing-000000",
    task: "Add a thing.",
    status: "queued",
    checks: [],
    activity: [],
    notes: [],
    draft: false,
    installFailed: false,
    cancelRequested: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...(options.project ? { projectId: "p1", installationId: null, repo: "Bakery site", branch: "main" } : {}),
    ...options.run,
  } as unknown as CodeRun;
  const project = options.project ? { id: "p1", clerkUserId: "user_1", name: "Bakery site", slug: "bakery-site", template: options.project.template, scaffolded: options.project.exists, deviceId: null, createdAt: new Date(), updatedAt: new Date() } : null;
  const workdir = project ? "/work/projects/bakery-site" : WORKDIR;
  const scaffolded: string[] = [];
  const rows = new Map([[run.id, run]]);
  const commands: string[] = [];
  const saved: unknown[] = [];
  const prs: Parameters<RunDeps["github"]["openPullRequest"]>[1][] = [];
  const queues = Object.fromEntries(Object.entries(options.checks ?? { "pnpm typecheck": [true, true], "pnpm test": [true, true] }).map(([k, v]) => [k, [...v]]));
  const files: Record<string, string | null> = { [`${workdir}/package.json`]: options.packageJson === undefined ? JSON.stringify({ scripts: { typecheck: "tsc", test: "vitest" } }) : options.packageJson };
  let clock = 0;
  const ok = (output = ""): CommandResult => ({ code: 0, output });
  const defaults = (command: string): CommandResult => {
    if (command.startsWith("git ls-remote")) return ok("");
    if (command.startsWith("test -d ")) return { code: options.project?.exists ? 0 : 1, output: "" };
    if (command === "git rev-parse HEAD") return ok("abc123\n");
    if (command === "ls -A") return ok("package.json\npnpm-lock.yaml\nsrc");
    if (command in queues) return { code: queues[command]!.shift() === false ? 1 : 0, output: `${command} output` };
    if (command === "git status --porcelain") return ok(" M src/a.ts");
    if (command.includes("> /work/change.patch")) files["/work/change.patch"] = options.patch ?? "+++ b/src/a.ts\n+export const a = 1;";
    if (command.includes("> /work/change.files")) files["/work/change.files"] = options.files ?? "21 src/a.ts";
    if (command.startsWith("git diff --stat")) return ok(" src/a.ts | 1 +");
    return ok();
  };
  const computer: Computer = {
    id: "sb_1",
    workdir,
    async run(command) {
      commands.push(command);
      for (const [pattern, result] of options.rules ?? []) if (pattern.test(command)) return typeof result === "function" ? result(command) : result;
      return defaults(command);
    },
    async writeFile(path, content) {
      files[path] = content;
    },
    async readFile(path) {
      return files[path] ?? null;
    },
    async tunnel(port) {
      return `https://sb-1-${port}.modal.host`;
    },
    async shutdown() {},
  };
  const deps: RunDeps = {
    store: {
      load: async (id) => rows.get(id) ?? null,
      update: async (id, values) => rows.set(id, { ...rows.get(id)!, ...values }),
      cancelRequested: async () => false,
      baseline: async () => options.baseline ?? null,
      saveBaseline: async (...args) => saved.push(args),
      project: async () => project,
      markScaffolded: async (id) => scaffolded.push(id),
    },
    boot: async () => {
      options.onBoot?.();
      return computer;
    },
    startCoder: async (_computer, input) => {
      await input.onLive("https://sb-1-4096.modal.host", "ses_1");
      return {
        async turn() {
          commands.push(CODER_TURN);
          if (options.coderFails) throw new CoderFailure(options.coderFails);
          clock += options.coderTurnMs ?? 60_000;
          return "Done.";
        },
        async close() {},
      };
    },
    github: {
      repoToken: async () => "ghs_token",
      botIdentity: async () => ({ name: "mates[bot]", email: "1+mates[bot]@users.noreply.github.com" }),
      openPullRequest: async (_token, input) => {
        prs.push(input);
        return { number: 7, url: "https://github.com/owner/app/pull/7", title: input.title, draft: !!input.draft, created: !input.update };
      },
    },
    keys: { create: async () => ({ key: "sk-or-v1-test", hash: "h1" }), usage: async () => 0.42, remove: async () => undefined },
    cap: async () => 3,
    summarise: async () => "- Added a thing",
    requesterName: async () => "Kenneth",
    record: async () => undefined,
    announce: async () => undefined,
    now: () => clock,
  };
  return { deps, run: () => rows.get(run.id)!, commands, prs, saved, files, scaffolded, id: run.id };
}

const CODER_TURN = "(coder turn)";
const coderRuns = (commands: string[]) => commands.filter((c) => c === CODER_TURN).length;
const signal = () => new AbortController().signal;

describe("a coding run", () => {
  it("opens a normal PR when the checks pass, running them once, after the change", async () => {
    const h = harness();
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.run()).toMatchObject({ status: "done", prNumber: 7, draft: false, runKeyHash: "h1", costUsd: 0.42 });
    // Nothing failed, so the project as it was never needed checking.
    expect(h.commands.filter((c) => c === "pnpm test")).toHaveLength(1);
    expect(h.saved).toHaveLength(0);
    expect(h.prs[0]).toMatchObject({ draft: false, base: "main", head: "mates/add-thing-000000" });
    expect(h.prs[0]!.update).toBeUndefined();
  });

  it("fixes a failing check on the next round, once the project as it was shows the change broke it", async () => {
    // Calls in order: after the change (test fails), the project as it was (passes), the fix.
    const h = harness({ checks: { "pnpm typecheck": [true, true, true], "pnpm test": [false, true, true] } });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(coderRuns(h.commands)).toBe(2);
    expect(h.run()).toMatchObject({ status: "done", draft: false });
    // What the project was like at this commit is kept, so the next run needn't check it again.
    expect(h.saved).toHaveLength(1);
  });

  it("opens a draft that needs attention when a check still fails", async () => {
    const h = harness({ checks: { "pnpm typecheck": [true, true, true, true, true], "pnpm test": [false, true, false, false, false] } });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(coderRuns(h.commands)).toBe(4);
    expect(h.run()).toMatchObject({ status: "done", draft: true });
    expect(h.run().notes).toContainEqual({ kind: "still_failing", text: "Still failing: `pnpm test`." });
    expect(h.prs[0]!.draft).toBe(true);
  });

  it("leaves checks that already failed before the change alone", async () => {
    const h = harness({ baseline: [{ name: "test", command: "pnpm test", passed: false, output: "" }], checks: { "pnpm typecheck": [true], "pnpm test": [false] } });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(coderRuns(h.commands)).toBe(1);
    expect(h.saved).toHaveLength(0);
    expect(h.run()).toMatchObject({ status: "done", draft: false });
    expect(h.run().notes).toContainEqual({ kind: "already_failing", text: "Already failing before this change: `pnpm test`." });
  });

  it("skips an install the package files say would change nothing", async () => {
    const h = harness();
    h.files[`${WORKDIR}/${INSTALL_STAMP}`] = installStamp({ "package.json": h.files[`${WORKDIR}/package.json`] });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.commands.some((c) => c.startsWith("pnpm install"))).toBe(false);
    expect(h.run()).toMatchObject({ status: "done" });
  });

  it("installs when they've changed, and stamps it for next time", async () => {
    const h = harness();
    h.files[`${WORKDIR}/${INSTALL_STAMP}`] = "an older stamp";
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.commands.some((c) => c.startsWith("pnpm install"))).toBe(true);
    expect(h.files[`${WORKDIR}/${INSTALL_STAMP}`]).toBe(installStamp({ "package.json": h.files[`${WORKDIR}/package.json`] }));
  });

  it("skips checks when dependencies won't install, and says so", async () => {
    const h = harness({ rules: [[/^pnpm install/, { code: 1, output: "ERR_PNPM_OUTDATED_LOCKFILE" }]] });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.commands).toContain("pnpm install --no-frozen-lockfile");
    expect(h.commands.some((c) => c === "pnpm test")).toBe(false);
    expect(h.run()).toMatchObject({ status: "done", installFailed: true, draft: false });
    expect(h.prs[0]!.body).toContain("Checks were skipped: dependencies didn’t install.");
  });

  it("fails without pushing when nothing changed", async () => {
    const h = harness({ rules: [[/^git status --porcelain$/, { code: 0, output: "" }]] });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.run()).toMatchObject({ status: "failed", error: "The coder finished without changing anything. Try describing the change in more detail." });
    expect(h.commands.some((c) => c.startsWith("git push"))).toBe(false);
  });

  it("blocks a secret in the change: nothing is pushed", async () => {
    const h = harness({ patch: `+++ b/src/config.ts\n+export const t = "ghp_${"x".repeat(36)}";`, files: "60 src/config.ts" });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.run()).toMatchObject({ status: "failed", error: "The change included what looks like a secret in src/config.ts. Nothing was pushed." });
    expect(h.commands.some((c) => c.startsWith("git push"))).toBe(false);
    expect(h.prs).toHaveLength(0);
  });

  it("says so when GitHub rejects the push", async () => {
    const h = harness({ rules: [[/^git push/, { code: 1, output: "protected branch" }]] });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.run()).toMatchObject({ status: "failed", error: "GitHub rejected the push. The branch may be protected or the bot lost access." });
  });

  it("stops when cancelled", async () => {
    const controller = new AbortController();
    const h = harness({ onBoot: () => controller.abort() });
    await executeCodeRun(h.id, controller.signal, h.deps);
    expect(h.run().status).toBe("cancelled");
    expect(h.prs).toHaveLength(0);
  });

  it("pushes what's ready as a draft when it runs out of time", async () => {
    const h = harness({ coderTurnMs: 45 * 60_000, checks: { "pnpm typecheck": [true, true], "pnpm test": [false, true] } });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(coderRuns(h.commands)).toBe(1);
    expect(h.run()).toMatchObject({ status: "done", draft: true });
    expect(h.run().notes.map((n) => n.kind)).toContain("out_of_time");
  });

  it("continues an existing branch: fetches the base and updates the PR", async () => {
    const h = harness({ rules: [[/^git ls-remote/, { code: 0, output: "abc\trefs/heads/mates/add-thing-000000" }]] });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.commands).toContain("git fetch --depth 50 origin main:refs/remotes/origin/main");
    expect(h.commands.some((c) => c.startsWith("git checkout -b"))).toBe(false);
    expect(h.prs[0]!.update).toMatch(/^## Update · /);
    expect(h.prs[0]!.comment).toBe("Pushed an update: Add a thing.");
  });
});

describe("a run in a project", () => {
  it("lays the template down on the first run, then saves the change to the project, with no push or PR", async () => {
    const h = harness({ project: { template: "node-api", exists: false } });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.scaffolded).toEqual(["p1"]);
    expect(h.files["/work/projects/bakery-site/src/app.ts"]).toContain("new Hono()");
    expect(h.commands.some((c) => c.startsWith("git -c user.name='Mates'") && c.includes("from the API template"))).toBe(true);
    expect(h.commands).toContain("sync /work/projects");
    expect(h.commands.some((c) => c.startsWith("git push") || c.startsWith("git clone"))).toBe(false);
    expect(h.prs).toHaveLength(0);
    expect(h.run().status).toBe("done");
    expect(h.run().prNumber).toBeUndefined();
  });

  it("keeps the project's files after the run, as of its commit", async () => {
    const h = harness({ project: { template: "vite-react", exists: true } });
    const snapshot = vi.fn(async () => undefined);
    await executeCodeRun(h.id, signal(), { ...h.deps, snapshot });
    expect(snapshot).toHaveBeenCalledWith(expect.anything(), { projectId: "p1", runId: h.id, commit: "abc123" });
    expect(h.run().status).toBe("done");
  });

  it("finishes the run even when its files couldn't be kept", async () => {
    const h = harness({ project: { template: "vite-react", exists: true } });
    await executeCodeRun(h.id, signal(), { ...h.deps, snapshot: async () => Promise.reject(new Error("volume busy")) });
    expect(h.run().status).toBe("done");
  });

  it("runs the checks the project's own project.json names", async () => {
    const h = harness({ project: { template: "python", exists: true }, checks: { "python3 -m pytest -q": [false, true, true] } });
    h.files["/work/projects/bakery-site/.mates/project.json"] = JSON.stringify({ scripts: [{ name: "Install", command: "PIP_BREAK_SYSTEM_PACKAGES=1 python3 -m pip install --quiet pytest", runOnWorktreeCreate: true }, { name: "Test", command: "python3 -m pytest -q", icon: "test" }] });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.scaffolded).toEqual([]);
    expect(h.commands).toContain("PIP_BREAK_SYSTEM_PACKAGES=1 python3 -m pip install --quiet pytest");
    expect(h.commands.filter((c) => c === "python3 -m pytest -q")).toHaveLength(3);
    // Cached per project, never shared with someone else's project of the same name.
    expect(h.saved[0]).toEqual(["project:p1", "abc123", expect.anything()]);
    expect(h.run().status).toBe("done");
  });

  it("puts the files back when the coder fails, and says nothing changed", async () => {
    const h = harness({ project: { template: "blank", exists: true }, coderFails: "Insufficient credits" });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.commands).toContain("git reset -q --hard && git clean -fdq -e node_modules && sync /work/projects");
    expect(h.run()).toMatchObject({ status: "failed", error: "Insufficient credits. Nothing was changed." });
  });
});

describe("when the coder itself fails", () => {
  it("says why, instead of blaming the request", async () => {
    const h = harness({ coderFails: "The coding model (openai/gpt-5.6-sol) keeps failing: Model not found: openrouter/openai/gpt-5.6-sol." });
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.run().status).toBe("failed");
    expect(String(h.run().error)).toContain("Model not found: openrouter/openai/gpt-5.6-sol");
    expect(h.commands.some((c) => c.startsWith("git push"))).toBe(false);
  });

  it("forgets where the coder was once the run ends", async () => {
    const h = harness();
    await executeCodeRun(h.id, signal(), h.deps);
    expect(h.run()).toMatchObject({ engineUrl: null, engineSession: null });
  });
});

describe("a run in a list", () => {
  it("is titled from its task and says where it runs", () => {
    const at = new Date("2026-12-09T10:00:00Z");
    const row = runRow({ id: "r1", task: "add a hello-world.txt file. Then stop", repo: "asaselink", projectId: "p1", branch: "main", status: "coding", deviceId: "d1", permissionMode: "supervised", prNumber: null, undoneAt: null, createdAt: at, updatedAt: at } as CodeRun);
    expect(row).toEqual({ id: "r1", title: "Add a hello-world.txt file", repo: "asaselink", projectId: "p1", branch: "main", status: "coding", place: "computer", permissionMode: "supervised", pr: null, undone: false, createdAt: at.toISOString(), updatedAt: at.toISOString() });
    expect(runRow({ ...({} as CodeRun), id: "r2", task: "Fix login", repo: "a/b", projectId: null, branch: "mates/fix", status: "done", deviceId: null, prNumber: 7, createdAt: at, updatedAt: at }).place).toBe("cloud");
  });
});

describe("a run's setup, in its timeline", () => {
  it("each line before the coder starts is a step, in order, and a check's result isn't one", async () => {
    const written: [string, string, string | null][] = [];
    const lines: string[] = [];
    const log = { add: (text: string) => void lines.push(text), flush: async () => {} };
    const setup = setupLog({ id: "r1", createdAt: new Date() } as CodeRun, log, {
      writeItems: async (_runId, rows) => void rows.forEach(({ item }) => written.push([item.id, item.status, item.title])),
    });
    setup.log.add("Starting the computer");
    setup.log.add("Checking the project before changing it");
    setup.log.add("npm test passed");
    setup.done();
    setup.log.add("Searching for menu");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(lines).toEqual(["Starting the computer", "Checking the project before changing it", "npm test passed", "Searching for menu"]);
    expect(written).toEqual([
      ["setup-1", "running", "Starting the computer"],
      ["setup-1", "completed", "Starting the computer"],
      ["setup-2", "running", "Checking the project first"],
      ["setup-2", "completed", "Checking the project first"],
    ]);
  });
});

describe("a run's card in the chat", () => {
  it("says where the run works, so the phone can say it too", () => {
    const run = { id: "r1", task: "Make a bakery site", repo: "bakery", projectId: "p1", branch: "main", status: "coding", deviceId: null, checks: [], activity: [], prNumber: null, prUrl: null, notes: [], error: null, draft: false, summary: null } as unknown as CodeRun;
    expect(codeCard(run).code).toMatchObject({ runId: "r1", projectId: "p1", place: "cloud" });
    expect(codeCard({ ...run, deviceId: "d1" }).code?.place).toBe("computer");
  });
});

describe("a run's permission mode", () => {
  it("is what was asked for, or full access for anything else", async () => {
    const { permissionModeOf } = await import("./code-projects.js");
    expect(permissionModeOf("supervised")).toBe("supervised");
    expect(permissionModeOf("auto-accept-edits")).toBe("auto-accept-edits");
    expect(permissionModeOf("auto")).toBe("full-access");
    expect(permissionModeOf(undefined)).toBe("full-access");
  });
});

describe("what the mate says when a run ends", () => {
  const done = { status: "done", repo: "portfolio", projectId: "p1", summary: "In the root of the existing local portfolio folder, create a plain-text file\n- Added `hello-world.txt` in the repository root containing exactly `hi`.\n- Confirmed git status shows only that file.", notes: [], error: null, draft: false, prNumber: null, task: "Add a hello file" } as unknown as CodeRun;

  it("is one plain sentence of what changed and where, not the coder's report", () => {
    expect(wrapUp(done)).toBe("Done: Added `hello-world.txt` in the repository root containing exactly `hi`. It’s saved in **portfolio**.");
    expect(wrapUp(done, "bakery.askorin.app")).toBe("Done: Added `hello-world.txt` in the repository root containing exactly `hi`. It’s saved in **portfolio**. Want me to publish this update to bakery.askorin.app?");
  });

  it("says what needs you, and falls back to the title without bullets", () => {
    const failing = { ...done, summary: "Fix the login page", notes: [{ kind: "still_failing", text: "the tests still fail." }] } as unknown as CodeRun;
    expect(wrapUp(failing)).toBe("Done: Fix the login page. It’s saved in **portfolio**. One thing needs you: the tests still fail.");
  });

  it("for a pull request, says where to review it; a failed run says why", () => {
    expect(wrapUp({ ...done, projectId: null, repo: "Owusu1946/mates", prNumber: 12 } as unknown as CodeRun)).toBe("Done: Added `hello-world.txt` in the repository root containing exactly `hi`. I opened **PR #12** in Owusu1946/mates for you to review.");
    expect(wrapUp({ ...done, status: "failed", error: "The coder stopped." } as unknown as CodeRun)).toBe("I couldn’t finish the change in portfolio. The coder stopped.");
  });
});

describe("how the project did before the change, asked only when a check fails", () => {
  const log = { add: () => {}, flush: async () => {} };
  const fake = (stash: { before: string; after: string; pop?: number }) => {
    const commands: string[] = [];
    let pushed = false;
    const computer = {
      workdir: WORKDIR,
      async run(command: string) {
        commands.push(command);
        if (command.startsWith("git status --porcelain")) return { code: 0, output: " M src/a.ts" };
        if (command === "git rev-parse -q --verify refs/stash") return { code: 0, output: pushed ? stash.after : stash.before };
        if (command.startsWith("git stash push")) pushed = true;
        if (command === "git stash pop -q") return { code: stash.pop ?? 0, output: "" };
        return { code: command === "pnpm test" ? 1 : 0, output: "" };
      },
    } as unknown as Computer;
    return { computer, commands };
  };
  const checks = [{ name: "test", command: "pnpm test" }];

  it("sets the change aside (not node_modules), checks, and puts the change back", async () => {
    const { computer, commands } = fake({ before: "", after: "s1" });
    const baseline = await checkBaseline(computer, checks, log, 60_000);
    expect(baseline).toEqual([expect.objectContaining({ command: "pnpm test", passed: false })]);
    expect(commands).toEqual(expect.arrayContaining(["git stash push -u -q -- . ':!node_modules'", "pnpm test", "git stash pop -q"]));
    expect(commands.indexOf("pnpm test")).toBeLessThan(commands.indexOf("git stash pop -q"));
  });

  it("doesn't check at all when the change couldn't be set aside, so nothing it broke is hidden", async () => {
    const { computer, commands } = fake({ before: "s0", after: "s0" });
    expect(await checkBaseline(computer, checks, log, 60_000)).toBeNull();
    expect(commands).not.toContain("pnpm test");
    expect(commands).not.toContain("git stash pop -q");
  });

  it("stops the run when the change can't be put back", async () => {
    const { computer } = fake({ before: "", after: "s1", pop: 1 });
    await expect(checkBaseline(computer, checks, log, 60_000)).rejects.toThrow(/couldn’t be put back/);
  });
});
