import type { CodeItem } from "@muse-clone/code-core";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { announce, publishPullRequest, realDeps, settleRun, titleOf, type CodeRun } from "./code-runs.js";
import { seqAt, writeItems } from "./code-session.js";
import { getDb } from "./db/client.js";
import { codeRuns, pcDevices } from "./db/schema.js";
import { botIdentity, repoToken } from "./github.js";
import { CODE_MODEL } from "./models.js";
import { createRunKey, deleteRunKey } from "./openrouter-keys.js";
import { callPc } from "./pc/pc-call.js";
import type { AppFrame } from "./pc/pc-link.logic.js";

/**
 * Coding runs on your own computer (docs/desktop/coding.md, PR 4): the run lives where the
 * workspace is, in the desktop app's code host, and reports back here. What's secret or billed stays
 * here: the run's capped model key and a one-repo push token go to the computer in memory for the
 * run, and the pull request is opened by this server as the mates' bot.
 */

/** A desktop that has the code host says so in its hello. */
export const CODE_CAPABILITY = "code";
/** A computer seen this recently is online enough to try; the call itself has the final say. */
const SEEN_MS = 3 * 60_000;
const ACTIVE = ["queued", "cloning", "coding", "checking", "pushing"] as const;
const ACTIVITY_LINES = 40;

/** One of your computers that can take a run in `repo`: linked to a folder there, online, not paused. */
export async function codeDeviceFor(userId: string, repo: string) {
  const [device] = await getDb()
    .select({ id: pcDevices.id })
    .from(pcDevices)
    .where(
      and(
        eq(pcDevices.clerkUserId, userId),
        eq(pcDevices.paused, false),
        gt(pcDevices.lastSeenAt, new Date(Date.now() - SEEN_MS)),
        sql`${pcDevices.codeRepos} @> ${JSON.stringify([repo])}::jsonb`,
        sql`${pcDevices.capabilities} @> ${JSON.stringify([CODE_CAPABILITY])}::jsonb`,
      ),
    )
    .orderBy(sql`${pcDevices.lastSeenAt} desc`)
    .limit(1);
  return device?.id ?? null;
}

/** What the code host is sent to start a run. Secrets travel only in this call, never stored there. */
export type DeviceRunStart = {
  runId: string;
  repo: string;
  baseBranch: string;
  branch: string;
  task: string;
  model: string;
  key: string;
  token: string;
  author: { name: string; email: string };
  /** How much the coder may do without asking; a computer from before this field gives full access. */
  permissionMode: CodeRun["permissionMode"];
};

/**
 * Hands a queued repo run to a computer. True when the computer took it; otherwise nothing changed
 * and the run goes to the cloud as before.
 */
export async function startOnDevice(run: CodeRun, deviceId: string, cap: number) {
  if (!run.installationId) return false;
  const key = await createRunKey(run.id, cap);
  try {
    const start: DeviceRunStart = {
      runId: run.id,
      repo: run.repo,
      baseBranch: run.baseBranch,
      branch: run.branch,
      task: run.task,
      model: CODE_MODEL,
      key: key.key,
      token: await repoToken(run.installationId, run.repo),
      author: await botIdentity(),
      permissionMode: run.permissionMode,
    };
    await callPc(run.clerkUserId, deviceId, "code.start", start, 30_000);
  } catch {
    await deleteRunKey(key);
    return false;
  }
  await getDb().update(codeRuns).set({ deviceId, runKeyHash: key.hash, status: "cloning", updatedAt: new Date() }).where(eq(codeRuns.id, run.id));
  return true;
}

/**
 * Hands a run in a folder project to the computer it's on. The computer finds the folder by the
 * project; nothing is pushed, so no token goes with it.
 */
export async function startFolderOnDevice(run: CodeRun, project: { id: string; name: string; deviceId: string | null }, cap: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!project.deviceId) return { ok: false, error: folderRefusal("NOT_A_FOLDER", project.name) };
  const key = await createRunKey(run.id, cap);
  try {
    await callPc(run.clerkUserId, project.deviceId, "code.start", { kind: "folder", runId: run.id, projectId: project.id, name: project.name, task: run.task, model: CODE_MODEL, key: key.key, permissionMode: run.permissionMode }, 30_000);
  } catch (error) {
    await deleteRunKey(key);
    return { ok: false, error: folderRefusal((error as { code?: unknown })?.code ?? (error as Error)?.message, project.name) };
  }
  await getDb().update(codeRuns).set({ deviceId: project.deviceId, runKeyHash: key.hash, status: "cloning", updatedAt: new Date() }).where(eq(codeRuns.id, run.id));
  return { ok: true };
}

/** Why a computer didn't take a folder run, as something you can act on. */
export function folderRefusal(code: unknown, name: string) {
  switch (code) {
    case "PC_OFFLINE":
    case "PC_TIMEOUT":
      return `${name} is on your computer, and Mates there isn’t answering. Open Mates on that computer, then ask again.`;
    case "PC_PAUSED":
      return `Mates is paused on the computer with ${name}. Resume it there, then ask again.`;
    case "UNKNOWN_METHOD":
      return `Mates on the computer with ${name} is out of date. Quit it fully, open it again, then ask again.`;
    case "FOLDER_NOT_ADDED":
      return `That computer doesn’t have ${name} on its list any more. Add it again in Settings, This computer, Code, then ask again.`;
    case "FOLDER_GONE":
      return `${name} isn’t where it was on your computer: it may have been moved or deleted. Add it again in Settings, This computer, Code.`;
    case "CODER_MISSING":
      return `Mates on that computer can’t find its coder. Reinstall Mates there, then ask again.`;
    default:
      return `The computer with ${name} couldn’t start the work${typeof code === "string" && code ? ` (${code.slice(0, 60)})` : ""}. Try again.`;
  }
}

/** Asks the computer running `run` to stop it; the run ends when the computer says so. */
export async function cancelOnDevice(run: Pick<CodeRun, "id" | "clerkUserId" | "deviceId">) {
  if (!run.deviceId) return;
  await callPc(run.clerkUserId, run.deviceId, "code.cancel", { runId: run.id }, 10_000).catch(() => undefined);
}

/** A message you send a run on your computer: its coder takes it at its next safe point. */
export async function steerOnDevice(run: Pick<CodeRun, "id" | "clerkUserId" | "deviceId">, text: string) {
  if (!run.deviceId) return false;
  return callPc(run.clerkUserId, run.deviceId, "code.steer", { runId: run.id, text }, 10_000).then(() => true, () => false);
}

/** Your answer to a question the coder on your computer asked. */
export async function respondOnDevice(run: Pick<CodeRun, "id" | "clerkUserId" | "deviceId">, requestId: string, decision: "accept" | "acceptAlways" | "decline") {
  if (!run.deviceId) return false;
  return callPc(run.clerkUserId, run.deviceId, "code.respond", { runId: run.id, requestId, decision }, 10_000).then(() => true, () => false);
}

type CodeFrame = Extract<AppFrame, { type: "code" }>;

const ITEM_TYPES = new Set(["user_message", "assistant_message", "reasoning", "command_execution", "file_change", "file_search", "web_search", "dynamic_tool", "approval", "error"]);

/** A row the computer sent, if it's shaped like one. */
const asItem = (raw: Record<string, unknown>): CodeItem | null =>
  typeof raw.id === "string" && raw.id.length <= 200 && typeof raw.type === "string" && ITEM_TYPES.has(raw.type) && typeof raw.status === "string" && typeof raw.turn === "number" ? (raw as CodeItem) : null;

/**
 * What a computer says about a run it's doing. Only the computer the run was handed to, for its
 * owner, while the run is still going, can say anything about it.
 */
export async function reportFromDevice(userId: string, deviceId: string, frame: CodeFrame, deps = realDeps()) {
  const [run] = await getDb()
    .select()
    .from(codeRuns)
    .where(and(eq(codeRuns.id, frame.runId), eq(codeRuns.clerkUserId, userId), eq(codeRuns.deviceId, deviceId), inArray(codeRuns.status, [...ACTIVE])));
  if (!run) return;

  const items = (frame.items ?? []).map(asItem).filter((item): item is CodeItem => item !== null);
  if (items.length) await writeItems(run.id, items.map((item) => ({ item, seq: seqAt(run.createdAt) })));

  const values: Partial<CodeRun> = {};
  if (frame.activity) values.activity = [...run.activity, { at: new Date().toISOString(), text: frame.activity }].slice(-ACTIVITY_LINES);
  if (frame.status) values.status = frame.status;
  if (frame.checks) values.checks = frame.checks;
  if (Object.keys(values).length) await deps.store.update(run.id, values);

  const outcome = frame.outcome;
  if (!outcome) return;
  const runKey = run.runKeyHash ? { key: "", hash: run.runKeyHash } : null;
  try {
    if (outcome.kind === "pushed") {
      const token = await deps.github.repoToken(run.installationId!, run.repo);
      const { pr, summary } = await publishPullRequest(run, { token, stat: outcome.stat, coderNotes: outcome.coderNotes, checks: outcome.checks, notes: outcome.notes, onBranch: outcome.onBranch, draft: outcome.failing || outcome.outOfTime }, deps);
      await deps.store.update(run.id, { status: "done", prNumber: pr.number, prUrl: pr.url, draft: pr.draft, checks: outcome.checks, notes: outcome.notes, summary: `${titleOf(run.task)}\n${summary}` });
    } else if (outcome.kind === "saved") {
      // A folder's change is already where it belongs: in the folder. Say what changed.
      const summary = await deps.summarise(run.task, outcome.stat, outcome.coderNotes, { userId: run.clerkUserId, source: "code", ref: run.id });
      await deps.store.update(run.id, { status: "done", checks: outcome.checks, notes: outcome.notes, summary: `${titleOf(run.task)}\n${summary}` });
    } else if (outcome.kind === "failed") {
      await deps.store.update(run.id, { status: "failed", error: outcome.error, notes: outcome.notes });
    } else {
      await deps.store.update(run.id, { status: "cancelled" });
    }
  } catch {
    await deps.store.update(run.id, { status: "failed", error: "The change was pushed, but the pull request couldn’t be opened. Try again." });
  } finally {
    // Your computer's minutes aren't billed: only what the run spent on the model.
    await settleRun(deps, run, runKey, null);
    await announce(run.id).catch(() => undefined);
  }
}
