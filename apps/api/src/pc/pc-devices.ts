import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { pcActivity, pcDevices, type PcGrants } from "../db/schema.js";
import type { CallLog, HelloDevice } from "./pc-link.logic.js";

/** The user's linked PCs and what mates did on them, as the app's routes read and change them. */

export const pcUpdateSchema = z.object({
  grants: z.object({ screen: z.boolean(), chrome: z.boolean(), internet: z.boolean() }).partial().strict().optional(),
  paused: z.boolean().optional(),
}).strict();
export type PcUpdate = z.infer<typeof pcUpdateSchema>;

/**
 * Records the PC's hello. Its row is created or refreshed, but only for its owner: the id taken by
 * another account gives null. Paused is kept if either side paused it (the phone may have paused it
 * while the PC was off); the app then adopts what `ready` says. Its timezone is kept when the hello
 * leaves it out, and its notifications switch is whatever the hello says.
 */
export async function upsertDevice(userId: string, device: HelloDevice, paused: boolean, extra: { timezone?: string; notify?: boolean } = {}) {
  const now = new Date();
  const fields = {
    name: device.name || null, platform: device.platform || null, appVersion: device.appVersion || null, capabilities: device.capabilities, lastSeenAt: now,
    notify: extra.notify ?? true,
    ...(extra.timezone ? { timezone: extra.timezone } : {}),
  };
  const [row] = await getDb()
    .insert(pcDevices)
    .values({ id: device.id, clerkUserId: userId, ...fields, paused })
    .onConflictDoUpdate({ target: pcDevices.id, set: { ...fields, paused: sql`${pcDevices.paused} OR ${paused}` }, setWhere: eq(pcDevices.clerkUserId, userId) })
    .returning({ grants: pcDevices.grants, paused: pcDevices.paused, activeAt: pcDevices.activeAt });
  return row ?? null;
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
    grants: row.grants as PcGrants,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
  }));
}

/** Changes the user's own PC's grants (merged) and paused; null when it isn't theirs. */
export async function updateDevice(userId: string, deviceId: string, update: PcUpdate) {
  const set = {
    ...(update.grants ? { grants: sql`${pcDevices.grants} || ${JSON.stringify(update.grants)}::jsonb` } : {}),
    ...(update.paused !== undefined ? { paused: update.paused } : {}),
  };
  const where = and(eq(pcDevices.id, deviceId), eq(pcDevices.clerkUserId, userId));
  const [row] = Object.keys(set).length
    ? await getDb().update(pcDevices).set(set).where(where).returning()
    : await getDb().select().from(pcDevices).where(where).limit(1);
  return row ? { id: row.id, paused: row.paused, grants: row.grants as PcGrants } : null;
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
