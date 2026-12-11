import { planUndo, undoResult, type UndoFile, type UndoResult, type UndoStep } from "@muse-clone/code-core";
import { and, eq, inArray } from "drizzle-orm";
import { snapshotProject } from "./code-files.js";
import { deviceRefusal } from "./code-previews.js";
import { ownedProject } from "./code-projects.js";
import { ownedCodeRun, titleOf, type CodeRun } from "./code-runs.js";
import { bootComputer, PROJECTS_ROOT, type Computer } from "./computer.js";
import { getDb } from "./db/client.js";
import { codeRuns } from "./db/schema.js";
import { callPc } from "./pc/pc-call.js";
import { perMinute } from "./usage/prices.js";
import { recordUsage } from "./usage/record.js";

/**
 * Undoing a finished run in a project (docs/desktop/coding.md, PR 5c): only the files it changed
 * go back, and only where they're still as it left them (code-core `planUndo`); anything changed
 * since is kept. A folder on your computer is undone there, from its checkpoints; a cloud project
 * in a short sandbox on its volume, as a commit "Undo: ...".
 */

const ACTIVE = ["queued", "cloning", "coding", "checking", "pushing"] as const;

/** Why a run can't be undone, or null when it can. */
export function undoRefusal(run: Pick<CodeRun, "projectId" | "status" | "undoneAt" | "deviceId" | "startCommit" | "endCommit" | "repo">, projectBusy: boolean): string | null {
  if (!run.projectId) return "A run on a GitHub repo is undone by closing its pull request.";
  if (run.status !== "done") return "Only a finished run can be undone.";
  if (run.undoneAt) return "This run was already undone.";
  if (projectBusy) return `Wait for the work in ${run.repo} to finish first.`;
  if (!run.deviceId && (!run.startCommit || !run.endCommit)) return "This run is from before Mates could undo. Ask your mate to change it back instead.";
  return null;
}

/** Lists each changed file's versions (git blob ids), as JSON on stdout. */
export const UNDO_GATHER_SCRIPT = String.raw`
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
const [start, end] = process.argv.slice(2);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const blob = (ref, path) => { try { return git("rev-parse", "--verify", "--quiet", ref + ":" + path); } catch { return null; } };
const paths = execFileSync("git", ["diff", "--name-only", "-z", "--no-renames", start, end], { encoding: "utf8" }).split("\0").filter(Boolean);
process.stdout.write(JSON.stringify(paths.map((path) => ({ path, before: blob(start, path), after: blob(end, path), current: existsSync(path) ? git("hash-object", "--", path) : null }))));
`;

/** Applies an undo's steps from a JSON file, then commits them if anything changed. */
export const UNDO_APPLY_SCRIPT = String.raw`
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const [stepsFile, start, messageFile] = process.argv.slice(2);
for (const step of JSON.parse(readFileSync(stepsFile, "utf8"))) {
  if (step.action === "delete") rmSync(step.path, { force: true });
  else if (step.action === "restore") {
    mkdirSync(dirname(step.path) || ".", { recursive: true });
    writeFileSync(step.path, execFileSync("git", ["cat-file", "--filters", start + ":" + step.path], { maxBuffer: 64 * 1024 * 1024 }));
  }
}
execFileSync("git", ["add", "-A"]);
try { execFileSync("git", ["diff", "--cached", "--quiet"]); } catch { execFileSync("git", ["commit", "-q", "-F", messageFile]); }
`;

export type UndoDeps = {
  boot(run: CodeRun, project: { id: string; slug: string }): Promise<Computer>;
  /** Keeps the project's files as the undo left them (code-files.ts); optional, for tests. */
  snapshot?(computer: Computer, info: { projectId: string; runId: string | null; commit: string | null }): Promise<void>;
  call: typeof callPc;
  record: typeof recordUsage;
  now(): number;
};

const realDeps: UndoDeps = {
  boot: (run, project) => bootComputer(`undo-${run.id}`, { project, timeoutMs: 10 * 60_000, idleTimeoutMs: 5 * 60_000, ports: [] }),
  snapshot: snapshotProject,
  call: callPc,
  record: recordUsage,
  now: () => Date.now(),
};

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

/** In a sandbox on the project's volume: plan from the files as they are, apply, commit, save. */
export async function undoInCloud(computer: Computer, run: Pick<CodeRun, "task">, start: string, end: string): Promise<UndoResult> {
  await computer.writeFile("/work/undo-gather.mjs", UNDO_GATHER_SCRIPT);
  const gathered = await computer.run(`node /work/undo-gather.mjs ${quote(start)} ${quote(end)}`, { timeoutMs: 120_000 });
  if (gathered.code !== 0) throw new Error("The project’s history couldn’t be read.");
  const steps: UndoStep[] = planUndo(JSON.parse(gathered.output) as UndoFile[]);
  if (steps.some((step) => step.action === "restore" || step.action === "delete")) {
    await computer.writeFile("/work/undo-apply.mjs", UNDO_APPLY_SCRIPT);
    await computer.writeFile("/work/undo-steps.json", JSON.stringify(steps));
    await computer.writeFile("/work/undo-message.txt", `Undo: ${titleOf(run.task)}`);
    await computer.run("git config user.name >/dev/null || git config user.name 'Mates'; git config user.email >/dev/null || git config user.email 'mates@users.noreply.github.com'");
    const applied = await computer.run("node /work/undo-apply.mjs /work/undo-steps.json " + quote(start) + " /work/undo-message.txt", { timeoutMs: 120_000 });
    if (applied.code !== 0) throw new Error("The changes couldn’t be put back.");
    const saved = await computer.run(`sync ${PROJECTS_ROOT}`);
    if (saved.code !== 0) throw new Error("The project’s files couldn’t be saved.");
  }
  return undoResult(steps);
}

export async function undoRun(userId: string, runId: string, deps = realDeps): Promise<{ result: UndoResult } | { error: string }> {
  const run = await ownedCodeRun(userId, runId);
  if (!run) return { error: "That run wasn’t found." };
  const project = run.projectId ? await ownedProject(userId, run.projectId) : null;
  const busy = run.projectId ? (await getDb().select({ id: codeRuns.id }).from(codeRuns).where(and(eq(codeRuns.projectId, run.projectId), inArray(codeRuns.status, [...ACTIVE])))).length > 0 : false;
  const refusal = undoRefusal(run, busy) ?? (project ? null : "That project was deleted.");
  if (refusal) return { error: refusal };

  let result: UndoResult;
  if (run.deviceId) {
    try {
      result = (await deps.call(userId, run.deviceId, "code.undo", { runId: run.id, projectId: run.projectId }, 60_000)) as UndoResult;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      return { error: code === "NOT_UNDOABLE" ? "This run can’t be undone: the folder isn’t a Git repo, so it kept no checkpoints." : deviceRefusal(error, project!.name) };
    }
  } else {
    const started = deps.now();
    const computer = await deps.boot(run, project!);
    try {
      result = await undoInCloud(computer, run, run.startCommit!, run.endCommit!);
      // The files as the undo left them, while this computer is still up.
      if (result.restored.length) {
        const commit = (await computer.run("git rev-parse HEAD")).output.trim() || null;
        await deps.snapshot?.(computer, { projectId: project!.id, runId: run.id, commit }).catch(() => undefined);
      }
    } catch (error) {
      return { error: error instanceof Error ? error.message : "The run couldn’t be undone." };
    } finally {
      await computer.shutdown().catch(() => undefined);
      const seconds = Math.max(1, Math.round((deps.now() - started) / 1000));
      await deps.record({ userId, source: "code", provider: "modal", ref: `undo-${run.id}`, seconds, costMicros: perMinute("SANDBOX_MINUTE", seconds), estimated: true, key: `undo:${run.id}:sandbox` }).catch(() => undefined);
    }
  }
  await getDb().update(codeRuns).set({ undoneAt: new Date(deps.now()), updatedAt: new Date(deps.now()) }).where(eq(codeRuns.id, run.id));
  return { result };
}
