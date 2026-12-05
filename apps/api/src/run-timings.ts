import { performanceEnabled, performanceEvent } from "./performance.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "./db/client.js";
import { delegations, runTimings } from "./db/schema.js";

type Stage = "startedAt" | "setupDoneAt" | "firstTokenAt" | "firstTextAt" | "doneAt";

export function hasVisibleText(content: Record<string, unknown>[]) {
  return content.some((part) => part.type === "text" && typeof part.text === "string" && part.text.trim().length > 0);
}

/** Routine runs bypass the chat submission route, so create their timing row when claimed. */
export async function ensureRunTiming(id: string, submittedAt: Date) {
  await getDb().insert(runTimings).values({ delegationId: id, submittedAt }).onConflictDoNothing();
}

/** The first observation wins, including when a run is retried or a model has several steps. */
export async function markRunTiming(id: string, stage: Stage) {
  await getDb().update(runTimings).set({ [stage]: new Date() }).where(and(eq(runTimings.delegationId, id), isNull(runTimings[stage])));
}

export async function markToolStep(id: string) {
  await getDb().update(runTimings).set({ toolSteps: sql`${runTimings.toolSteps} + 1` }).where(eq(runTimings.delegationId, id));
}

/** The mobile client sends elapsed monotonic time, avoiding phone/server clock skew. */
export async function recordClientFirstText(userId: string, id: string, elapsedMs: number) {
  if (!z.string().uuid().safeParse(id).success) return false;
  const [owned] = await getDb().select({ id: delegations.id }).from(delegations).where(and(eq(delegations.id, id), eq(delegations.clerkUserId, userId)));
  if (!owned) return false;
  const recorded = await getDb().update(runTimings).set({ clientFirstTextMs: elapsedMs }).where(and(eq(runTimings.delegationId, id), isNull(runTimings.clientFirstTextMs))).returning({ id: runTimings.delegationId });
  if (recorded.length && performanceEnabled()) {
    try { console.info(JSON.stringify({ ...performanceEvent({ stage: "client_first_text", flow: "chat", ref: id }, elapsedMs, "ok"), layer: "client" })); } catch { /* Optional telemetry must not fail the existing acknowledgement. */ }
  }
  return true;
}
