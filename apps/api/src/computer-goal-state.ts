import { and, eq, inArray, isNull, lt, sql, type SQL } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { computerGoals, type ComputerEvidence, type ComputerGoalStatus, type ComputerWaitingFor } from "./db/schema.js";

type Goal = typeof computerGoals.$inferSelect;
export type ComputerGoalProgress = Partial<Pick<Goal, "steps" | "approvals" | "files" | "recordingPath" | "model" | "costUsd">>;
type GoalOutcome =
  | { status: "done"; summary: string; evidence: ComputerEvidence[] }
  | { status: "failed"; error: string }
  | { status: "cancelled" };

export type ComputerGoalCommand =
  | { type: "start" }
  | { type: "wait"; waitingFor: ComputerWaitingFor; question: string | null }
  | { type: "reply"; reply: string }
  | { type: "hand-back" }
  | { type: "consume-reply"; reply: string | null }
  | { type: "request-cancel" }
  | { type: "finish"; outcome: GoalOutcome; progress?: ComputerGoalProgress }
  | { type: "cancel-queued" }
  | { type: "fail-queued"; error: string }
  | { type: "expire"; status: "running" | "waiting"; before: Date; error: string };

type Change = {
  from: ComputerGoalStatus[];
  values: Partial<Goal>;
  waitingFor?: ComputerWaitingFor[];
  reply?: string | null;
  before?: Date;
  requiresUncancelled?: boolean;
};

const active: ComputerGoalStatus[] = ["queued", "running", "waiting"];
const clearWaiting = { waitingFor: null, question: null, reply: null };

function progressFields(progress: ComputerGoalProgress) {
  return {
    ...(progress.steps !== undefined ? { steps: progress.steps } : {}),
    ...(progress.approvals !== undefined ? { approvals: progress.approvals } : {}),
    ...(progress.files !== undefined ? { files: progress.files } : {}),
    ...(progress.recordingPath !== undefined ? { recordingPath: progress.recordingPath } : {}),
    ...(progress.model !== undefined ? { model: progress.model } : {}),
    ...(progress.costUsd !== undefined ? { costUsd: progress.costUsd } : {}),
  };
}

// The same command rules drive conditional database writes and in-memory store adapters.
function computerGoalChange(command: ComputerGoalCommand): Change {
  switch (command.type) {
    case "start":
      return { from: ["queued"], requiresUncancelled: true, values: { status: "running", ...clearWaiting, error: null } };
    case "wait":
      return { from: ["running"], requiresUncancelled: true, values: { status: "waiting", waitingFor: command.waitingFor, question: command.question, reply: null, error: null } };
    case "reply":
      return { from: ["waiting"], waitingFor: ["login", "approval", "question"], requiresUncancelled: true, values: { status: "running", ...clearWaiting, reply: command.reply, error: null } };
    case "hand-back":
      return { from: ["waiting"], waitingFor: ["user_control"], requiresUncancelled: true, values: { status: "running", ...clearWaiting, reply: "handback", error: null } };
    case "consume-reply":
      return { from: ["running"], reply: command.reply, requiresUncancelled: true, values: clearWaiting };
    case "request-cancel":
      return { from: active, values: { cancelRequested: true } };
    case "finish": {
      const outcome = command.outcome;
      return {
        from: ["running", "waiting"],
        requiresUncancelled: outcome.status !== "cancelled",
        values: { ...progressFields(command.progress ?? {}), ...clearWaiting, status: outcome.status, error: null, summary: null, evidence: [],
          ...(outcome.status === "done" ? { summary: outcome.summary, evidence: outcome.evidence } : {}),
          ...(outcome.status === "failed" ? { error: outcome.error } : {}),
        },
      };
    }
    case "cancel-queued":
      return { from: ["queued"], values: { status: "cancelled", ...clearWaiting, error: null, summary: null, evidence: [] } };
    case "fail-queued":
      return { from: ["queued"], requiresUncancelled: true, values: { status: "failed", ...clearWaiting, error: command.error, summary: null, evidence: [] } };
    case "expire":
      return { from: [command.status], before: command.before, values: { status: "failed", ...clearWaiting, error: command.error, summary: null, evidence: [] } };
  }
}

export function applyComputerGoalCommand(goal: Goal, command: ComputerGoalCommand, at = new Date()): Goal | null {
  const change = computerGoalChange(command);
  if (!change.from.includes(goal.status) || (change.requiresUncancelled && goal.cancelRequested)
    || (change.waitingFor && (!goal.waitingFor || !change.waitingFor.includes(goal.waitingFor)))
    || ("reply" in change && goal.reply !== change.reply)
    || (change.before && goal.updatedAt >= change.before)) return null;
  return { ...goal, ...change.values, ...(command.type === "expire" && goal.cancelRequested ? { status: "cancelled" as const, error: null } : {}), updatedAt: at };
}

function commandWhere(command: ComputerGoalCommand) {
  const change = computerGoalChange(command);
  const where: SQL[] = [inArray(computerGoals.status, change.from)];
  if (change.requiresUncancelled) where.push(eq(computerGoals.cancelRequested, false));
  if (change.waitingFor) where.push(inArray(computerGoals.waitingFor, change.waitingFor));
  if (change.reply !== undefined) where.push(change.reply === null ? isNull(computerGoals.reply) : eq(computerGoals.reply, change.reply));
  if (change.before) where.push(lt(computerGoals.updatedAt, change.before));
  const values = command.type === "expire" ? { ...change.values,
    status: sql`CASE WHEN ${computerGoals.cancelRequested} THEN 'cancelled' ELSE 'failed' END`,
    error: sql`CASE WHEN ${computerGoals.cancelRequested} THEN NULL ELSE ${command.error} END`,
  } : change.values;
  return { values, where };
}

export async function commandComputerGoal(id: string, command: ComputerGoalCommand, userId?: string) {
  const { values, where } = commandWhere(command);
  where.push(eq(computerGoals.id, id));
  if (userId !== undefined) where.push(eq(computerGoals.clerkUserId, userId));
  const [row] = await getDb().update(computerGoals).set({ ...values, updatedAt: new Date() }).where(and(...where)).returning();
  return row ?? null;
}

export async function expireComputerGoals(command: Extract<ComputerGoalCommand, { type: "expire" }>) {
  const { values, where } = commandWhere(command);
  return getDb().update(computerGoals).set({ ...values, updatedAt: new Date() }).where(and(...where)).returning();
}

export async function updateComputerGoalProgress(id: string, progress: ComputerGoalProgress) {
  const [row] = await getDb().update(computerGoals).set({ ...progressFields(progress), updatedAt: new Date() })
    .where(and(eq(computerGoals.id, id), inArray(computerGoals.status, ["running", "waiting"]), eq(computerGoals.cancelRequested, false))).returning();
  return row ?? null;
}
