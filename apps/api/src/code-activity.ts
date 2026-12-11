import type { CodeItem } from "@muse-clone/code-core";
import { buildActivity, estimateFrom } from "@muse-clone/code-core/timeline";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { apnsConfigured, sendLiveActivity } from "./apns.js";
import { activityPayload, planPush } from "./code-activity.logic.js";
import { getDb } from "./db/client.js";
import { codeRunActivities, codeRunItems, codeRuns } from "./db/schema.js";

/**
 * A build's Live Activity, kept current by push while the phone is locked. The phone starts it
 * when it sees a run begin and gives the API its push token (POST /v1/code-runs/:id/live-activity);
 * from then on every change to the run (a status, an item) syncs it here, in the API for runs on a
 * computer and in the Trigger worker for cloud runs.
 */

/** How long runs take for this person: the middle of their last ten that finished. */
async function estimateFor(userId: string) {
  const recent = await getDb()
    .select({ createdAt: codeRuns.createdAt, updatedAt: codeRuns.updatedAt })
    .from(codeRuns)
    .where(and(eq(codeRuns.clerkUserId, userId), eq(codeRuns.status, "done")))
    .orderBy(desc(codeRuns.createdAt))
    .limit(10);
  return estimateFrom(recent.map((run) => run.updatedAt.getTime() - run.createdAt.getTime()));
}

/** Records the phone's activity for a run; answers with what the phone needs to draw it the same way. */
export async function registerActivity(userId: string, runId: string, activity: { activityId: string; token: string }) {
  const [run] = await getDb().select({ createdAt: codeRuns.createdAt }).from(codeRuns).where(and(eq(codeRuns.id, runId), eq(codeRuns.clerkUserId, userId)));
  if (!run) return null;
  await getDb()
    .insert(codeRunActivities)
    .values({ runId, activityId: activity.activityId, clerkUserId: userId, token: activity.token })
    // A new token for the same activity (iOS rotates them) replaces the old.
    .onConflictDoUpdate({ target: [codeRunActivities.runId, codeRunActivities.activityId], set: { token: activity.token, apnsEnvironment: null } });
  return { estimateMs: await estimateFor(userId), startedAt: run.createdAt.toISOString() };
}

/** Items arrive in bursts; one look every few seconds is enough, unless the run's status moved. */
const lastLook = new Map<string, number>();
const LOOK_EVERY_MS = 4_000;

/**
 * Pushes what a run's activities should now show, when it has changed enough to be worth it
 * (code-activity.logic.ts `planPush`). Quiet when APNs isn't set up or nobody follows the run.
 */
export async function syncRunActivity(runId: string, options: { force?: boolean } = {}, now = () => Date.now()) {
  if (!apnsConfigured()) return;
  const at = now();
  if (!options.force && at - (lastLook.get(runId) ?? 0) < LOOK_EVERY_MS) return;
  lastLook.set(runId, at);

  const activities = await getDb().select().from(codeRunActivities).where(and(eq(codeRunActivities.runId, runId), isNull(codeRunActivities.endedAt)));
  if (!activities.length) return;
  const [run] = await getDb().select().from(codeRuns).where(eq(codeRuns.id, runId));
  if (!run) return;
  const items = (await getDb().select({ item: codeRunItems.item }).from(codeRunItems).where(eq(codeRunItems.runId, runId)).orderBy(asc(codeRunItems.seq))).map((row) => row.item as CodeItem);
  const props = buildActivity({ runId, title: run.repo, projectId: run.projectId, items, status: run.status, startedAtMs: run.createdAt.getTime(), estimateMs: await estimateFor(run.clerkUserId), nowMs: at });

  for (const activity of activities) {
    const plan = planPush({ tone: activity.lastTone, text: activity.lastText, at: activity.lastPushedAt?.getTime() ?? null }, props, at);
    if (!plan.send) continue;
    const result = await sendLiveActivity(activity.token, activityPayload(props, plan, at), { priority: plan.priority, environment: activity.apnsEnvironment }).catch(() => null);
    const key = and(eq(codeRunActivities.runId, runId), eq(codeRunActivities.activityId, activity.activityId));
    if (result?.ok) {
      await getDb().update(codeRunActivities).set({ lastTone: props.tone, lastText: props.text, lastPushedAt: new Date(at), apnsEnvironment: result.environment, ...(plan.event === "end" ? { endedAt: new Date(at) } : {}) }).where(key);
    } else if (result?.gone) {
      await getDb().update(codeRunActivities).set({ endedAt: new Date(at) }).where(key);
    } else if (result) {
      console.warn("live_activity_push_failed", { runId, status: result.status, reason: result.reason });
    }
  }
  if (props.tone === "done" || props.tone === "failed" || props.tone === "stopped") lastLook.delete(runId);
}

/** For the places that change a run: never let a push hold up or break the run itself. */
export function syncRunActivitySoon(runId: string, force = false) {
  void syncRunActivity(runId, { force }).catch((error: unknown) => console.warn("live_activity_sync_failed", { runId, error: error instanceof Error ? error.message : String(error) }));
}
