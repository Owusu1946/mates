import { DateTime } from "luxon";
import { z } from "zod";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { chats, computerGoals, delegations, deliveries, deviceTokens, findings, morningBriefs, proactiveNotifications } from "./db/schema.js";
import { canBeTexted, textNotice } from "./texting/texting.js";
import { canNotifyDesktop, desktopNotice, type NoticeRef } from "./pc/pc-notify.js";
import { getMateNotificationSettings, isWithinQuietHours, MATE_DAILY_UNPROMPTED_LIMIT, nextQuietHoursEnd, resolveMateIdForChat, USER_DAILY_UNPROMPTED_LIMIT } from "./notification-settings.js";

/** A reply still going after this is long enough to notify even while the app is open. */
export const WATCHED_REPLY_MS = 60_000;
const RETURN_TRIP_BATCH_MS = 20_000;
const WATCHING_MS = 30_000;

/** Routines, watches, habits, calls, missions, and Slack asks are not a reply the person is reading. */
const UNSOLICITED_RUN = /^(occurrence_|watch_|habit_|call_|manual_|mission_|slack:|text:)/;
const PROACTIVE_RUN = /^(occurrence_|watch_|habit_)/;
export const isProactiveRun = (requestKey: string) => PROACTIVE_RUN.test(requestKey);

/**
 * Short chat replies stay quiet while the app is open. The push is still sent, so the phone
 * shows it once the app is in the background. Longer work, and anything the person did not
 * just ask for in the app, always notifies.
 */
export function quietInForeground(run: { requestKey: string; createdAt: Date }, now = Date.now()) {
  if (UNSOLICITED_RUN.test(run.requestKey)) return false;
  return now - run.createdAt.getTime() < WATCHED_REPLY_MS;
}

/** Keep lock-screen copy brief and plain while retaining the useful result signal. */
export function findingPushBody(status: string, finding: { summary: string | null } | undefined) {
  const summary = finding?.summary?.split(/\r?\n/)[0]?.replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim();
  const failedPlaceholder = status === "failed" && /^(?:your result is ready(?: to view)?|this task couldn’t be completed)\.?$/i.test(summary ?? "");
  const excerpt = summary && summary.length > 2 && !failedPlaceholder
    ? summary.length > 120
      ? `${summary.slice(0, 117).replace(/\s+\S*$/, "").trimEnd()}…`
      : summary
    : null;
  if (status === "waiting") return excerpt ? `Needs your input: ${excerpt}` : "Needs your input to continue.";
  if (status === "failed") return excerpt ? `Couldn’t finish: ${excerpt}` : "This task couldn’t be completed.";
  return excerpt ?? "Your result is ready to view.";
}

export async function deliverFindings() {
  const results = await getDb().select({ run: delegations, summary: findings.summary, title: chats.title, kind: chats.kind, mateId: chats.mateId, leaderMateId: chats.leaderMateId })
    .from(findings).innerJoin(delegations, eq(delegations.id, findings.delegationId))
    .leftJoin(chats, eq(chats.id, delegations.chatId))
    // A run started by a text is answered by text (texting/), not a push as well.
    .where(sql`${delegations.requestKey} !~ '^(occurrence_|watch_|habit_|text:)' AND ${delegations.status} <> 'cancelled'
      AND ${findings.createdAt} > now() - interval '7 days'
      AND (EXISTS (SELECT 1 FROM device_tokens device WHERE device.clerk_user_id = ${delegations.clerkUserId}
        AND device.enabled = true AND ${findings.createdAt} >= device.updated_at)
        -- Or the desktop app (pc/pc-notify.ts), with the same rule: no backlog from before it linked.
        OR EXISTS (SELECT 1 FROM pc_devices pd WHERE pd.clerk_user_id = ${delegations.clerkUserId}
          AND pd.notify = true AND ${findings.createdAt} >= pd.created_at))
      AND NOT EXISTS (SELECT 1 FROM deliveries old WHERE old.delegation_id = ${delegations.id}
        AND old.status IN ('sending', 'receipt_pending', 'delivered', 'uncertain'))
      AND NOT EXISTS (SELECT 1 FROM proactive_notifications pn WHERE pn.source_key = 'return-trip:run:' || ${delegations.id}::text)`)
    .orderBy(findings.createdAt).limit(50);
  for (const item of results) {
    const mateId = item.mateId ?? item.leaderMateId ?? await resolveMateIdForChat(item.run.clerkUserId, item.run.chatId);
    if (!mateId) continue; // Legacy chats retain their per-device delivery path.
    await pushReturnTripToUser({ userId: item.run.clerkUserId, chatId: item.run.chatId, mateId,
      sourceKey: `run:${item.run.id}`, title: item.title ?? "Mates", body: findingPushBody(item.run.status, { summary: item.summary }),
      data: { delegationId: item.run.id, chatId: item.run.chatId, chatKind: item.kind },
    });
  }
  // Opt-in never sends a backlog; retries are independent from agent execution.
  await getDb().execute(sql`INSERT INTO deliveries(delegation_id,token)
    SELECT f.delegation_id,d.token FROM findings f
    JOIN delegations r ON r.id=f.delegation_id
    JOIN device_tokens d ON d.clerk_user_id=f.clerk_user_id
    WHERE d.enabled=true AND f.created_at>=d.updated_at AND f.created_at>now()-interval '7 days'
      AND r.request_key !~ '^(occurrence_|watch_|habit_)'
      AND NOT EXISTS (SELECT 1 FROM proactive_notifications pn WHERE pn.source_key = 'return-trip:run:' || r.id::text)
    ON CONFLICT (delegation_id,token) DO NOTHING`);
  const due = await getDb().select().from(deliveries).where(and(inArray(deliveries.status, ["pending", "receipt_pending"]), lte(deliveries.nextAttemptAt, new Date()))).limit(50);
  for (const delivery of due) {
    const [device] = await getDb().select().from(deviceTokens).where(eq(deviceTokens.token, delivery.token));
    const [run] = await getDb().select().from(delegations).where(eq(delegations.id, delivery.delegationId));
    if (!device?.enabled || device.clerkUserId !== run?.clerkUserId || !run) {
      await getDb().update(deliveries).set({ status: "disabled" }).where(eq(deliveries.id, delivery.id));
      continue;
    }
    // A queued result can become irrelevant before the dispatcher sends it.
    if (delivery.status === "pending" && run.status === "cancelled") {
      await getDb().update(deliveries).set({ status: "disabled", error: "Run was cancelled before notification delivery" }).where(eq(deliveries.id, delivery.id));
      continue;
    }
    // Older pending rows created before the proactive outbox was deployed must not bypass it.
    if (delivery.status === "pending" && isProactiveRun(run.requestKey)) {
      await getDb().update(deliveries).set({ status: "disabled", error: "Moved to proactive notification policy" }).where(eq(deliveries.id, delivery.id));
      continue;
    }
    if (delivery.status === "pending") {
      const [outbox] = await getDb().select({ id: proactiveNotifications.id }).from(proactiveNotifications)
        .where(eq(proactiveNotifications.sourceKey, `return-trip:run:${run.id}`)).limit(1);
      if (outbox) {
        await getDb().update(deliveries).set({ status: "disabled", error: "Moved to return-trip outbox" }).where(eq(deliveries.id, delivery.id));
        continue;
      }
    }
    if (delivery.status === "receipt_pending") {
      try {
        const response = await expoRequest("getReceipts", { ids: [delivery.receiptId] });
        const receipt = response.data?.[delivery.receiptId!];
        if (!receipt) continue;
        await getDb().update(deliveries).set({ status: receipt.status === "ok" ? "delivered" : "failed", error: receipt.status === "ok" ? null : "Push delivery was rejected" }).where(eq(deliveries.id, delivery.id));
        if (receipt.details?.error === "DeviceNotRegistered") await getDb().update(deviceTokens).set({ enabled: false }).where(eq(deviceTokens.token, device.token));
      } catch { /* Receipt polling never repeats the notification. */ }
      continue;
    }
    const local = DateTime.now().setZone(device.timezone);
    const quiet = device.quietStart === device.quietEnd ? false : device.quietStart < device.quietEnd ? local.hour >= device.quietStart && local.hour < device.quietEnd : local.hour >= device.quietStart || local.hour < device.quietEnd;
    if (quiet) {
      let end = local.set({ hour: device.quietEnd, minute: 0, second: 0, millisecond: 0 });
      if (end <= local) end = end.plus({ days: 1 });
      await getDb().update(deliveries).set({ nextAttemptAt: end.toJSDate() }).where(eq(deliveries.id, delivery.id));
      continue;
    }
    const [claimed] = await getDb().update(deliveries).set({ status: "sending", attempts: sql`${deliveries.attempts} + 1` }).where(and(eq(deliveries.id, delivery.id), eq(deliveries.status, "pending"))).returning();
    if (!claimed) continue;
    try {
      // Mates and groups speak under their own name, and a tap opens their chat; everything else
      // comes from the app and opens the result in the feed.
      const [chat] = run.chatId ? await getDb().select({ kind: chats.kind, title: chats.title }).from(chats).where(eq(chats.id, run.chatId)) : [];
      const [finding] = await getDb().select({ summary: findings.summary }).from(findings).where(eq(findings.delegationId, run.id)).limit(1);
      const title = chat && (chat.kind === "mate" || chat.kind === "group") ? chat.title : "Mates";
      const result = await expoRequest("send", { to: device.token, title, body: findingPushBody(run.status, finding), data: { delegationId: run.id, chatId: run.chatId, chatKind: chat?.kind ?? null, url: `mates://feed?runId=${run.id}`, ...(quietInForeground(run) ? { quietInForeground: true } : {}) }, sound: "default" });
      const ticket = result.data;
      await getDb().update(deliveries).set({ status: ticket?.status === "ok" && ticket.id ? "receipt_pending" : "failed", receiptId: ticket?.id ?? null, error: ticket?.status === "ok" ? null : "Push request was rejected", nextAttemptAt: new Date(Date.now() + 120_000) }).where(eq(deliveries.id, delivery.id));
      if (ticket?.details?.error === "DeviceNotRegistered") await getDb().update(deviceTokens).set({ enabled: false }).where(eq(deviceTokens.token, device.token));
    } catch {
      // The provider might have accepted it before a timeout. Never resend blindly.
      await getDb().update(deliveries).set({ status: "uncertain", error: "Notification outcome is unknown. Your result is saved in Mates." }).where(eq(deliveries.id, delivery.id));
    }
  }

  const proactiveRuns = await getDb().select({
    run: delegations,
    summary: findings.summary,
    chatTitle: chats.title,
    chatKind: chats.kind,
    mateId: chats.mateId,
    leaderMateId: chats.leaderMateId,
  }).from(findings)
    .innerJoin(delegations, eq(delegations.id, findings.delegationId))
    .leftJoin(chats, eq(chats.id, delegations.chatId))
    .where(sql`${delegations.requestKey} ~ '^(occurrence_|watch_|habit_)'
      AND NOT EXISTS (SELECT 1 FROM proactive_notifications pn WHERE pn.source_key = 'finding:' || ${delegations.id}::text)`)
    .orderBy(findings.createdAt)
    .limit(50);
  for (const item of proactiveRuns) {
    const mateId = item.mateId ?? item.leaderMateId ?? await resolveMateIdForChat(item.run.clerkUserId, item.run.chatId);
    if (!mateId) continue;
    const title = item.chatTitle ?? "Mates";
    await pushProactiveToUser({
      userId: item.run.clerkUserId,
      mateId,
      sourceKey: `finding:${item.run.id}`,
      title,
      body: findingPushBody(item.run.status, { summary: item.summary }),
      data: { delegationId: item.run.id, chatId: item.run.chatId, chatKind: item.chatKind ?? null, url: `mates://feed?runId=${item.run.id}` },
    });
  }
  await deliverPendingProactiveNotifications();
}

type PushMessage = { title: string; body: string; data: Record<string, unknown> };

/**
 * Sends one notification to the user's desktop app and every enabled phone. While the desktop got it
 * and was in use in the last few minutes, the phone stays quiet (`desktopActive`, also no text).
 */
async function pushToUserDetailed(userId: string, message: PushMessage, ref: NoticeRef = {}) {
  const desktop = await desktopNotice(userId, message, undefined, ref);
  if (desktop.delivered && desktop.active) return { accepted: true, desktopActive: true };
  const devices = await getDb().select().from(deviceTokens).where(and(eq(deviceTokens.clerkUserId, userId), eq(deviceTokens.enabled, true)));
  let pushed = false;
  for (const device of devices) {
    try {
      const result = await expoRequest("send", { to: device.token, ...message, sound: "default", priority: "high" });
      if (result.data?.status === "ok") pushed = true;
      if (result.data?.details?.error === "DeviceNotRegistered") await getDb().update(deviceTokens).set({ enabled: false }).where(eq(deviceTokens.token, device.token));
    } catch { /* One failing device must not block the others. */ }
  }
  return { accepted: pushed || desktop.delivered, desktopActive: false };
}

/** Sends one notification to the desktop app and every enabled phone; true when any of them accepted it. */
export async function pushToUser(userId: string, message: PushMessage) {
  return (await pushToUserDetailed(userId, message)).accepted;
}

export type ProactivePushInput = {
  userId: string;
  mateId: string;
  /** Stable source identity so dispatcher retries do not create another notification. */
  sourceKey: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  urgent?: boolean;
};

/** Persist, budget and send one unprompted notification. Quiet-hour and brief deferrals survive restarts. */
export async function pushProactiveToUser(input: ProactivePushInput, now = new Date()) {
  const data = typeof input.data.chatId === "string"
    ? input.data
    : { ...input.data, chatId: `mate_${input.mateId}` };
  const [queued] = await getDb().insert(proactiveNotifications).values({
    clerkUserId: input.userId,
    mateId: input.mateId,
    sourceKey: input.sourceKey,
    title: input.title,
    body: input.body,
    data,
    urgent: input.urgent ?? false,
    nextAttemptAt: now,
    updatedAt: now,
  }).onConflictDoNothing({ target: proactiveNotifications.sourceKey }).returning({ id: proactiveNotifications.id });
  if (!queued) return false;
  return dispatchProactiveNotification(queued.id, now);
}

/** A user-requested result uses the same durable outbox without consuming the unprompted budget. */
export async function pushReturnTripToUser(input: Omit<ProactivePushInput, "mateId" | "urgent"> & { chatId: string | null; mateId?: string | null }) {
  const mateId = input.mateId ?? await resolveMateIdForChat(input.userId, input.chatId);
  if (!mateId) return false;
  const [queued] = await getDb().insert(proactiveNotifications).values({
    clerkUserId: input.userId, mateId, sourceKey: `return-trip:${input.sourceKey}`,
    title: input.title, body: input.body, data: input.data,
    nextAttemptAt: new Date(Date.now() + RETURN_TRIP_BATCH_MS),
  }).onConflictDoNothing({ target: proactiveNotifications.sourceKey }).returning({ id: proactiveNotifications.id });
  return !!queued;
}

/** The minute dispatcher resumes quiet-hour deferrals and marks abandoned send claims uncertain. */
export async function deliverPendingProactiveNotifications(now = new Date()) {
  await getDb().update(proactiveNotifications)
    .set({ status: "uncertain", updatedAt: now })
    .where(and(eq(proactiveNotifications.status, "sending"), lte(proactiveNotifications.sentAt, new Date(now.getTime() - 10 * 60_000))));
  const due = await getDb().select({ id: proactiveNotifications.id }).from(proactiveNotifications)
    .where(and(inArray(proactiveNotifications.status, ["queued", "quiet"]), lte(proactiveNotifications.nextAttemptAt, now)))
    .orderBy(proactiveNotifications.nextAttemptAt)
    .limit(50);
  for (const row of due) await dispatchProactiveNotification(row.id, now).catch(() => undefined);
}

async function watchingChat(userId: string, chatId: unknown, now: Date, resultAt: Date) {
  if (typeof chatId !== "string") return false;
  const [chat] = await getDb().select({ watchedAt: chats.watchedAt }).from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.clerkUserId, userId))).limit(1);
  return !!chat?.watchedAt && chat.watchedAt.getTime() >= Math.max(now.getTime() - WATCHING_MS, resultAt.getTime());
}

async function obsoleteReturnTripNotice(sourceKey: string) {
  const runId = /^return-trip:run:([0-9a-f-]{36})$/i.exec(sourceKey)?.[1];
  if (runId) {
    const [run] = await getDb().select({ status: delegations.status, clerkUserId: delegations.clerkUserId, agentRunId: delegations.agentRunId, createdAt: delegations.createdAt })
      .from(delegations).where(eq(delegations.id, runId)).limit(1);
    if (!run || run.status === "cancelled") return true;
    if (run.status !== "waiting") return false;
    const [resumed] = await getDb().select({ id: delegations.id }).from(delegations)
      .where(and(eq(delegations.clerkUserId, run.clerkUserId), sql`${delegations.createdAt} > ${run.createdAt}`,
        sql`${delegations.request}->>'resumeRunId' = ${run.agentRunId}::text`)).limit(1);
    return !!resumed;
  }
  const computerId = /^return-trip:computer:([0-9a-f-]{36}):waiting:/i.exec(sourceKey)?.[1];
  if (!computerId) return false;
  const [goal] = await getDb().select({ status: computerGoals.status }).from(computerGoals).where(eq(computerGoals.id, computerId)).limit(1);
  return !goal || goal.status !== "waiting";
}

/** Claim a user's ready results together, then send one push with an inbox target when needed. */
async function dispatchReturnTripBatch(userId: string, now: Date) {
  const candidates = await getDb().select().from(proactiveNotifications)
    .where(and(eq(proactiveNotifications.clerkUserId, userId), inArray(proactiveNotifications.status, ["queued", "quiet"]),
      lte(proactiveNotifications.nextAttemptAt, now), sql`${proactiveNotifications.sourceKey} LIKE 'return-trip:%'`,
      sql`${proactiveNotifications.sourceKey} NOT LIKE '%:blocked-reminder'`))
    .orderBy(proactiveNotifications.createdAt).limit(20);
  const ready: string[] = [];
  for (const candidate of candidates) {
    if (await obsoleteReturnTripNotice(candidate.sourceKey)) {
      await getDb().update(proactiveNotifications).set({ status: "suppressed", updatedAt: now })
        .where(and(eq(proactiveNotifications.id, candidate.id), inArray(proactiveNotifications.status, ["queued", "quiet"])));
      continue;
    }
    if (await watchingChat(userId, candidate.data.chatId, now, candidate.createdAt)) {
      await getDb().update(proactiveNotifications).set({ status: "suppressed", updatedAt: now })
        .where(and(eq(proactiveNotifications.id, candidate.id), inArray(proactiveNotifications.status, ["queued", "quiet"])));
      continue;
    }
    const settings = await getMateNotificationSettings(userId, candidate.mateId);
    if (isWithinQuietHours({ now, timezone: settings.timezone, quietStart: settings.quietStart, quietEnd: settings.quietEnd })) {
      const nextAttemptAt = nextQuietHoursEnd(now, settings.timezone, settings.quietEnd) ?? new Date(now.getTime() + 60_000);
      await getDb().update(proactiveNotifications).set({ status: "quiet", nextAttemptAt, updatedAt: now })
        .where(and(eq(proactiveNotifications.id, candidate.id), inArray(proactiveNotifications.status, ["queued", "quiet"])));
      continue;
    }
    ready.push(candidate.id);
  }
  if (!ready.length) return false;
  const claimed = await getDb().update(proactiveNotifications)
    .set({ status: "sending", sentAt: now, updatedAt: now })
    .where(and(inArray(proactiveNotifications.id, ready), inArray(proactiveNotifications.status, ["queued", "quiet"]), lte(proactiveNotifications.nextAttemptAt, now)))
    .returning({ id: proactiveNotifications.id, mateId: proactiveNotifications.mateId, title: proactiveNotifications.title, body: proactiveNotifications.body, data: proactiveNotifications.data });
  if (!claimed.length) return false;
  const message = claimed.length === 1
    ? { title: claimed[0]!.title, body: claimed[0]!.body, data: claimed[0]!.data }
    : { title: "Mates", body: `${claimed.length} updates from your mates. Open to see them.`, data: { url: "/return-trips", returnTripIds: claimed.map((item) => item.id) } };
  // The desktop gets the row's id, or, for a batch, a notice that covers each row (pc/pc-notify.ts).
  const pushed = await pushToUserDetailed(userId, message, claimed.length === 1 ? { id: claimed[0]!.id } : { covers: claimed.map((item) => item.id) });
  // Also as a text to a linked phone (texting/), unless they're at the desktop; one result opens its chat from the text.
  const single = claimed.length === 1 ? claimed[0]! : null;
  const texted = !pushed.desktopActive && await textNotice(userId, {
    key: claimed[0]!.id, mateId: single?.mateId ?? null, items: claimed.map(({ title, body }) => ({ title, body })),
    chatId: typeof single?.data.chatId === "string" ? single.data.chatId : null, withLink: !!single,
  }, now).catch((error) => (console.warn("text_notice_failed", { message: error instanceof Error ? error.message : String(error) }), false));
  const accepted = pushed.accepted || texted;
  await getDb().update(proactiveNotifications)
    .set({ status: accepted ? "sent" : "failed", sentAt: accepted ? now : null, updatedAt: now })
    .where(inArray(proactiveNotifications.id, claimed.map((item) => item.id)));
  return accepted;
}

async function dispatchProactiveNotification(id: string, now: Date) {
  const [notice] = await getDb().select().from(proactiveNotifications).where(eq(proactiveNotifications.id, id)).limit(1);
  if (!notice || !["queued", "quiet"].includes(notice.status)) return false;
  const blockedRunId = /^return-trip:run:([0-9a-f-]{36}):blocked-reminder$/i.exec(notice.sourceKey)?.[1];
  const blockedComputerId = /^return-trip:computer:([0-9a-f-]{36}):blocked-reminder$/i.exec(notice.sourceKey)?.[1];
  const blockedMissionId = /^return-trip:mission:([0-9a-f-]{36}):blocked-reminder$/i.exec(notice.sourceKey)?.[1];
  if (blockedRunId || blockedComputerId || blockedMissionId) {
    const current = (blockedRunId ? await getDb().execute(sql`SELECT 1 FROM delegations d WHERE d.id = ${blockedRunId} AND d.status = 'waiting'
      AND NOT EXISTS (SELECT 1 FROM delegations resumed WHERE resumed.clerk_user_id = d.clerk_user_id
        AND resumed.created_at > d.created_at
        AND resumed.request->>'resumeRunId' = d.agent_run_id::text) LIMIT 1`)
      : blockedComputerId ? await getDb().execute(sql`SELECT 1 FROM computer_goals WHERE id = ${blockedComputerId} AND status = 'waiting' LIMIT 1`)
        : await getDb().execute(sql`SELECT 1 FROM missions WHERE id = ${blockedMissionId} AND status = 'needs_input' LIMIT 1`)) as { rows?: unknown[] };
    if (!current.rows?.length) {
      await getDb().update(proactiveNotifications).set({ status: "suppressed", updatedAt: now }).where(and(eq(proactiveNotifications.id, id), inArray(proactiveNotifications.status, ["queued", "quiet"])));
      return false;
    }
  }
  const returnTrip = notice.sourceKey.startsWith("return-trip:");
  if (returnTrip && await obsoleteReturnTripNotice(notice.sourceKey)) {
    await getDb().update(proactiveNotifications).set({ status: "suppressed", updatedAt: now })
      .where(and(eq(proactiveNotifications.id, id), inArray(proactiveNotifications.status, ["queued", "quiet"])));
    return false;
  }
  if (returnTrip && await watchingChat(notice.clerkUserId, notice.data.chatId, now, notice.createdAt)) {
    await getDb().update(proactiveNotifications).set({ status: "suppressed", updatedAt: now })
      .where(and(eq(proactiveNotifications.id, id), inArray(proactiveNotifications.status, ["queued", "quiet"])));
    return false;
  }
  const settings = await getMateNotificationSettings(notice.clerkUserId, notice.mateId);
  const devices = await getDb().select({ token: deviceTokens.token }).from(deviceTokens)
    .where(and(eq(deviceTokens.clerkUserId, notice.clerkUserId), eq(deviceTokens.enabled, true)));
  if (!devices.length && !(await canBeTexted(notice.clerkUserId)) && !(await canNotifyDesktop(notice.clerkUserId)) || !returnTrip && settings.mode === "off") {
    await getDb().update(proactiveNotifications).set({ status: "suppressed", updatedAt: now }).where(and(eq(proactiveNotifications.id, id), inArray(proactiveNotifications.status, ["queued", "quiet"])));
    return false;
  }
  if (!returnTrip && settings.mode === "urgent_only" && !notice.urgent) {
    await getDb().update(proactiveNotifications).set({ status: "brief", updatedAt: now }).where(and(eq(proactiveNotifications.id, id), inArray(proactiveNotifications.status, ["queued", "quiet"])));
    return false;
  }
  if (!notice.urgent && isWithinQuietHours({ now, timezone: settings.timezone, quietStart: settings.quietStart, quietEnd: settings.quietEnd })) {
    const nextAttemptAt = nextQuietHoursEnd(now, settings.timezone, settings.quietEnd) ?? new Date(now.getTime() + 60_000);
    await getDb().update(proactiveNotifications).set({ status: "quiet", nextAttemptAt, updatedAt: now })
      .where(and(eq(proactiveNotifications.id, id), inArray(proactiveNotifications.status, ["queued", "quiet"])));
    return false;
  }
  if (returnTrip && !notice.sourceKey.endsWith(":blocked-reminder"))
    return dispatchReturnTripBatch(notice.clerkUserId, now);

  const start = DateTime.fromJSDate(now).setZone(settings.timezone).startOf("day").toJSDate();
  const end = DateTime.fromJSDate(now).setZone(settings.timezone).plus({ days: 1 }).startOf("day").toJSDate();
  const claim = await getDb().execute(sql`
    WITH gate_lock AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(42, hashtext(${notice.clerkUserId}))
    ), counts AS MATERIALIZED (
      SELECT
        count(*) FILTER (WHERE n.mate_id = ${notice.mateId})::int AS mate_count,
        count(*)::int AS user_count
      FROM proactive_notifications n CROSS JOIN gate_lock
      WHERE n.clerk_user_id = ${notice.clerkUserId}
        AND n.sent_at >= ${start} AND n.sent_at < ${end}
        AND n.urgent = false AND n.source_key NOT LIKE 'return-trip:%'
        AND n.status IN ('sending', 'sent', 'uncertain')
    ), decision AS MATERIALIZED (
      SELECT ${notice.urgent || returnTrip} OR (mate_count < ${MATE_DAILY_UNPROMPTED_LIMIT} AND user_count < ${USER_DAILY_UNPROMPTED_LIMIT}) AS allowed FROM counts
    ), changed AS (
      UPDATE proactive_notifications n
      SET status = CASE WHEN decision.allowed THEN 'sending' ELSE ${typeof notice.data.morningBriefId !== "string" ? "brief" : "suppressed"} END,
          sent_at = CASE WHEN decision.allowed THEN ${now} ELSE NULL END,
          updated_at = ${now}
      FROM decision
      WHERE n.id = ${notice.id} AND n.status IN ('queued', 'quiet')
      RETURNING n.status
    ) SELECT status FROM changed
  `) as unknown as { rows?: { status: string }[] };
  const status = claim.rows?.[0]?.status;
  if (status !== "sending") return false;

  const pushed = await pushToUserDetailed(notice.clerkUserId, { title: notice.title, body: notice.body, data: notice.data }, { id: notice.id });
  // Also as a text to a linked phone (texting/), unless they're at the desktop; something that needs them links to its chat.
  const texted = !pushed.desktopActive && await textNotice(notice.clerkUserId, {
    key: notice.id, mateId: notice.mateId, items: [{ title: notice.title, body: notice.body }],
    chatId: typeof notice.data.chatId === "string" ? notice.data.chatId : null, withLink: notice.urgent || notice.sourceKey.endsWith(":blocked-reminder"),
  }, now).catch((error) => (console.warn("text_notice_failed", { message: error instanceof Error ? error.message : String(error) }), false));
  const accepted = pushed.accepted || texted;
  await getDb().update(proactiveNotifications).set({ status: accepted ? "sent" : "failed", sentAt: accepted ? now : null, updatedAt: now }).where(eq(proactiveNotifications.id, notice.id));
  if (accepted && typeof notice.data.morningBriefId === "string") {
    await getDb().update(morningBriefs).set({ pushAcceptedAt: now, updatedAt: now })
      .where(and(eq(morningBriefs.id, notice.data.morningBriefId), eq(morningBriefs.clerkUserId, notice.clerkUserId)));
  }
  return accepted;
}

async function expoRequest(path: string, payload: unknown): Promise<any> {
  const response = await fetch(`https://exp.host/--/api/v2/push/${path}`, { method: "POST", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/json", ...(process.env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}) }, body: JSON.stringify(payload) });
  if (!response.ok) throw new Error("PUSH_PROVIDER_UNAVAILABLE");
  return response.json();
}

export async function retryDelivery(userId: string, runId: string) {
  if (!z.string().uuid().safeParse(runId).success) return false;
  const [run] = await getDb().select().from(delegations).where(and(eq(delegations.id, runId), eq(delegations.clerkUserId, userId)));
  if (!run) return false;
  await getDb().update(deliveries).set({ status: "pending", error: null, nextAttemptAt: new Date() }).where(and(eq(deliveries.delegationId, runId), eq(deliveries.status, "failed")));
  return true;
}
