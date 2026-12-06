import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { pcActivity, pcDevices, proactiveNotifications, type PcGrants } from "../db/schema.js";
import { PC_REPLAY_MAX, type CallLog, type HelloDevice, type SentNotice } from "./pc-link.logic.js";

/** The user's linked PCs and what mates did on them, as the app's routes read and change them. */

export const pcUpdateSchema = z.object({
  grants: z.object({ screen: z.boolean(), chrome: z.boolean(), internet: z.boolean() }).partial().strict().optional(),
  paused: z.boolean().optional(),
  /** This PC's notifications switch (Settings → Notifications on the PC). */
  notify: z.boolean().optional(),
}).strict();
export type PcUpdate = z.infer<typeof pcUpdateSchema>;

/**
 * Records the PC's hello. Its row is created or refreshed, but only for its owner: the id taken by
 * another account gives null. Paused is kept if either side paused it (the phone may have paused it
 * while the PC was off); the app then adopts what `ready` says. Its timezone is kept when the hello
 * leaves it out, and its notifications switch is whatever the hello says.
 *
 * `secretHash` keeps a new device secret's hash (a hello with a Clerk token rotates it). A hello with
 * a device secret passes `requireSecretHash` instead: the row is only refreshed while it still has
 * that hash, so a secret revoked a moment ago gives null.
 */
export async function upsertDevice(userId: string, device: HelloDevice, paused: boolean, extra: { timezone?: string; notify?: boolean; secretHash?: string; requireSecretHash?: string } = {}) {
  const now = new Date();
  const fields = {
    name: device.name || null, platform: device.platform || null, appVersion: device.appVersion || null, capabilities: device.capabilities, lastSeenAt: now,
    notify: extra.notify ?? true,
    ...(extra.timezone ? { timezone: extra.timezone } : {}),
    ...(extra.secretHash ? { secretHash: extra.secretHash } : {}),
  };
  const owner = eq(pcDevices.clerkUserId, userId);
  const [row] = await getDb()
    .insert(pcDevices)
    .values({ id: device.id, clerkUserId: userId, ...fields, paused })
    .onConflictDoUpdate({ target: pcDevices.id, set: { ...fields, paused: sql`${pcDevices.paused} OR ${paused}` }, setWhere: extra.requireSecretHash ? and(owner, eq(pcDevices.secretHash, extra.requireSecretHash)) : owner })
    .returning({ grants: pcDevices.grants, paused: pcDevices.paused, activeAt: pcDevices.activeAt });
  return row ?? null;
}

/** A PC's owner and its device secret's hash, for a hello that comes with a secret. */
export async function secretOf(deviceId: string) {
  const [row] = await getDb().select({ userId: pcDevices.clerkUserId, secretHash: pcDevices.secretHash }).from(pcDevices).where(eq(pcDevices.id, deviceId)).limit(1);
  return row ?? null;
}

/** Forgets the user's own PC's device secret (signing out); false when the PC isn't theirs. */
export async function revokeDeviceSecret(userId: string, deviceId: string) {
  const rows = await getDb().update(pcDevices).set({ secretHash: null }).where(and(eq(pcDevices.id, deviceId), eq(pcDevices.clerkUserId, userId))).returning({ id: pcDevices.id });
  return rows.length > 0;
}

/** Notices the user was sent since then (results and unprompted ones), newest first, to send a PC again on linking. */
export async function recentSentNotices(userId: string, since: Date): Promise<SentNotice[]> {
  return getDb()
    .select({ id: proactiveNotifications.id, title: proactiveNotifications.title, body: proactiveNotifications.body, data: proactiveNotifications.data, sentAt: proactiveNotifications.sentAt })
    .from(proactiveNotifications)
    .where(and(eq(proactiveNotifications.clerkUserId, userId), eq(proactiveNotifications.status, "sent"), gte(proactiveNotifications.sentAt, since)))
    .orderBy(desc(proactiveNotifications.sentAt))
    .limit(PC_REPLAY_MAX * 3);
}

export async function setDevicePaused(userId: string, deviceId: string, paused: boolean) {
  await getDb().update(pcDevices).set({ paused }).where(and(eq(pcDevices.id, deviceId), eq(pcDevices.clerkUserId, userId)));
}

export async function touchDevice(userId: string, deviceId: string) {
  await getDb().update(pcDevices).set({ lastSeenAt: new Date() }).where(and(eq(pcDevices.id, deviceId), eq(pcDevices.clerkUserId, userId)));
}

/** The person is using this PC: while recent, the phone stays quiet (pc-notify.ts). */
export async function setDeviceActive(userId: string, deviceId: string, at: Date) {
  await getDb().update(pcDevices).set({ activeAt: at }).where(and(eq(pcDevices.id, deviceId), eq(pcDevices.clerkUserId, userId)));
}

export async function listDevices(userId: string, online: (deviceId: string) => boolean) {
  const rows = await getDb().select().from(pcDevices).where(eq(pcDevices.clerkUserId, userId)).orderBy(desc(pcDevices.lastSeenAt));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    platform: row.platform,
    online: online(row.id),
    paused: row.paused,
    notify: row.notify,
    grants: row.grants as PcGrants,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
  }));
}

/** Changes the user's own PC's grants (merged), paused and notifications switch; null when it isn't theirs. */
export async function updateDevice(userId: string, deviceId: string, update: PcUpdate) {
  const set = {
    ...(update.grants ? { grants: sql`${pcDevices.grants} || ${JSON.stringify(update.grants)}::jsonb` } : {}),
    ...(update.paused !== undefined ? { paused: update.paused } : {}),
    ...(update.notify !== undefined ? { notify: update.notify } : {}),
  };
  const where = and(eq(pcDevices.id, deviceId), eq(pcDevices.clerkUserId, userId));
  const [row] = Object.keys(set).length
    ? await getDb().update(pcDevices).set(set).where(where).returning()
    : await getDb().select().from(pcDevices).where(where).limit(1);
  return row ? { id: row.id, paused: row.paused, notify: row.notify, grants: row.grants as PcGrants } : null;
}

export async function listActivity(userId: string) {
  const rows = await getDb()
    .select({ id: pcActivity.id, deviceId: pcActivity.deviceId, method: pcActivity.method, detail: pcActivity.detail, ok: pcActivity.ok, at: pcActivity.at })
    .from(pcActivity)
    .where(eq(pcActivity.clerkUserId, userId))
    .orderBy(desc(pcActivity.at))
    .limit(50);
  return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
}

export async function logActivity(entry: CallLog) {
  await getDb().insert(pcActivity).values({ clerkUserId: entry.userId, deviceId: entry.deviceId, method: entry.method.slice(0, 60), detail: entry.detail, ok: entry.ok });
}
