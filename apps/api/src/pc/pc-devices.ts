import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { pcActivity, pcDevices, proactiveNotifications, type PcGrants } from "../db/schema.js";
import { PC_REPLAY_MAX, type CallLog, type HelloDevice, type SentNotice } from "./pc-link.logic.js";


export const pcUpdateSchema = z.object({
  grants: z.object({ screen: z.boolean(), chrome: z.boolean(), internet: z.boolean() }).partial().strict().optional(),
  paused: z.boolean().optional(),

  notify: z.boolean().optional(),
}).strict();
export type PcUpdate = z.infer<typeof pcUpdateSchema>;

export async function upsertDevice(userId: string, device: HelloDevice, paused: boolean, extra: { timezone?: string; notify?: boolean; secretHash?: string; requireSecretHash?: string; codeRepos?: string[] } = {}) {
  const now = new Date();
  const fields = {
    name: device.name || null, platform: device.platform || null, appVersion: device.appVersion || null, capabilities: device.capabilities, lastSeenAt: now,
    notify: extra.notify ?? true,
    ...(extra.timezone ? { timezone: extra.timezone } : {}),
    ...(extra.secretHash ? { secretHash: extra.secretHash } : {}),
    ...(extra.codeRepos ? { codeRepos: extra.codeRepos } : {}),
  };
  const owner = eq(pcDevices.clerkUserId, userId);
  const [row] = await getDb()
    .insert(pcDevices)
    .values({ id: device.id, clerkUserId: userId, ...fields, paused })
    .onConflictDoUpdate({ target: pcDevices.id, set: { ...fields, paused: sql`${pcDevices.paused} OR ${paused}` }, setWhere: extra.requireSecretHash ? and(owner, eq(pcDevices.secretHash, extra.requireSecretHash)) : owner })
    .returning({ grants: pcDevices.grants, paused: pcDevices.paused, activeAt: pcDevices.activeAt });
  return row ?? null;
}

export async function secretOf(deviceId: string) {
  const [row] = await getDb().select({ userId: pcDevices.clerkUserId, secretHash: pcDevices.secretHash }).from(pcDevices).where(eq(pcDevices.id, deviceId)).limit(1);
  return row ?? null;
}

export async function revokeDeviceSecret(userId: string, deviceId: string) {
  const rows = await getDb().update(pcDevices).set({ secretHash: null }).where(and(eq(pcDevices.id, deviceId), eq(pcDevices.clerkUserId, userId))).returning({ id: pcDevices.id });
  return rows.length > 0;
}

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

/** The repos you've linked to folders on this computer, so mates can code there. */
export async function setDeviceCodeRepos(userId: string, deviceId: string, codeRepos: string[]) {
  await getDb().update(pcDevices).set({ codeRepos }).where(and(eq(pcDevices.id, deviceId), eq(pcDevices.clerkUserId, userId)));
}
