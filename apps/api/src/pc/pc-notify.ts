import { and, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { pcDevices } from "../db/schema.js";
import { publicUrl } from "./pc-call.js";
import { hostsPcLinks, pcRegistry } from "./pc-link.js";
import { noticeText, PC_NOTIFY_BODY_MAX, PC_NOTIFY_TITLE_MAX, type PcRegistry } from "./pc-link.logic.js";

/**
 * The desktop app as a notification channel, next to the phone's push and texting. A notice goes
 * as a `notify` frame to each of the user's linked PCs that has notifications on. The API holds
 * the links (pc-link.ts), so the worker asks it over POST /internal/pc/notify with PC_LINK_SECRET.
 *
 * `active` says a PC that got it was in use in the last 3 minutes: then the phone stays quiet
 * (delivery.ts skips Expo push and the text).
 *
 * Each notice has an id, so the app shows it once and acknowledges it (`notified`): the outbox row's
 * id when there is one (the same id a PC gets if it's sent again on linking), otherwise a random one.
 * A batch of results has its own id and `covers` its rows, so its ack acknowledges each of them.
 */

/** A PC in use this recently counts as active: the phone stays quiet. */
export const PC_ACTIVE_MS = 3 * 60_000;
/** A PC seen this recently may still be linked (it pings every 25 s; lastSeenAt is written once a minute). */
export const PC_REACHABLE_MS = 2 * 60_000;

export type DesktopMessage = { title: string; body: string; data: Record<string, unknown> };
export type DesktopNoticeResult = { delivered: boolean; active: boolean };
/** Which notice this is: its outbox row's id, or the rows a batch stands for. */
export type NoticeRef = { id?: string; covers?: string[] };

const NONE: DesktopNoticeResult = { delivered: false, active: false };

export const pcNotifySchema = z.object({
  userId: z.string().min(1).max(200),
  title: z.string().max(PC_NOTIFY_TITLE_MAX),
  body: z.string().max(PC_NOTIFY_BODY_MAX),
  data: z.record(z.string(), z.unknown()).optional().default({}),
  id: z.string().min(1).max(100).optional(),
  covers: z.array(z.string().min(1).max(100)).max(50).optional(),
});

const replySchema = z.object({ delivered: z.boolean(), active: z.boolean() });

/** The message cut to what a PC takes. */
export const desktopMessage = (message: DesktopMessage): DesktopMessage => noticeText(message);

/** Sends the notice to the user's PCs linked in this registry that take notifications, under one id. */
export function noticeLinked(registry: PcRegistry, userId: string, message: DesktopMessage, now = Date.now(), nextId: () => string = () => crypto.randomUUID(), ref: NoticeRef = {}): DesktopNoticeResult {
  const { title, body, data } = desktopMessage(message);
  const id = ref.id ?? nextId();
  if (ref.covers?.length) registry.acks.cover(id, ref.covers, now);
  let delivered = false;
  let active = false;
  for (const deviceId of registry.devicesOf(userId)) {
    const state = registry.notifyState(deviceId);
    if (!state?.notify) continue;
    if (!registry.send(deviceId, { type: "notify", id, title, body, data })) continue;
    delivered = true;
    if (now - state.activeAt <= PC_ACTIVE_MS) active = true;
  }
  return { delivered, active };
}

/** A PC of the user's with notifications on, seen in the last 2 minutes. */
async function recentlySeen(userId: string, now: number) {
  const [row] = await getDb().select({ id: pcDevices.id }).from(pcDevices)
    .where(and(eq(pcDevices.clerkUserId, userId), eq(pcDevices.notify, true), gte(pcDevices.lastSeenAt, new Date(now - PC_REACHABLE_MS))))
    .limit(1);
  return !!row;
}

/** From the worker: the API sends it to the PCs it holds. */
async function noticeThroughApi(userId: string, message: DesktopMessage, now: number, ref: NoticeRef): Promise<DesktopNoticeResult> {
  const secret = process.env.PC_LINK_SECRET;
  if (!secret || !(await recentlySeen(userId, now))) return NONE;
  const response = await fetch(`${publicUrl()}/internal/pc/notify`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-mates-internal": secret },
    body: JSON.stringify({ userId, ...desktopMessage(message), ...ref }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`The API answered ${response.status}.`);
  const reply = replySchema.safeParse(await response.json().catch(() => null));
  if (!reply.success) throw new Error("The API's answer wasn't a notice result.");
  return reply.data;
}

/**
 * Sends a notice to the user's desktop app: `delivered` when any PC got it, `active` when one that
 * did was in use in the last 3 minutes. Never throws; a failure is nothing delivered.
 */
export async function desktopNotice(userId: string, message: DesktopMessage, now = Date.now(), ref: NoticeRef = {}): Promise<DesktopNoticeResult> {
  try {
    if (hostsPcLinks() || pcRegistry.devicesOf(userId).length) return noticeLinked(pcRegistry, userId, message, now, undefined, ref);
    return await noticeThroughApi(userId, message, now, ref);
  } catch (error) {
    console.warn("desktop_notice_failed", { message: error instanceof Error ? error.message : String(error) });
    return NONE;
  }
}

/** Whether the user's desktop app can take a notice: linked here with notifications on, or seen lately. */
export async function canNotifyDesktop(userId: string, now = Date.now()) {
  if (pcRegistry.devicesOf(userId).some((deviceId) => pcRegistry.notifyState(deviceId)?.notify)) return true;
  try {
    return await recentlySeen(userId, now);
  } catch (error) {
    console.warn("desktop_reach_failed", { message: error instanceof Error ? error.message : String(error) });
    return false;
  }
}
