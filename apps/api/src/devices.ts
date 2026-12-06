import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { deviceTokens, pcDevices } from "./db/schema.js";

/**
 * Where you're signed in, for Settings → Account → Devices: phones that get your notifications
 * (device_tokens) and computers linked through the desktop app (pc_devices).
 *
 * A phone's push token is a credential, so it never leaves the server: each phone goes by a short
 * hash of it. Signing a phone out turns its notifications off, as switching them off on the phone
 * does; the phone can turn them back on. A computer is signed out with DELETE /v1/pc/:id/secret.
 */

export const phoneIdOf = (token: string) => createHash("sha256").update(token).digest("hex").slice(0, 16);

export type PhoneRow = { token: string; timezone: string; updatedAt: Date };
export type ComputerRow = { id: string; name: string | null; platform: string | null; lastSeenAt: Date | null; signedIn: boolean };

export type DeviceStore = {
  /** The user's phones with notifications on. */
  phones(userId: string): Promise<PhoneRow[]>;
  /** Turns one of the user's phones' notifications off; false when it isn't theirs. */
  disablePhone(userId: string, token: string): Promise<boolean>;
  computers(userId: string): Promise<ComputerRow[]>;
};

export const deviceStore: DeviceStore = {
  phones: (userId) =>
    getDb()
      .select({ token: deviceTokens.token, timezone: deviceTokens.timezone, updatedAt: deviceTokens.updatedAt })
      .from(deviceTokens)
      .where(and(eq(deviceTokens.clerkUserId, userId), eq(deviceTokens.enabled, true)))
      .orderBy(desc(deviceTokens.updatedAt)),
  async disablePhone(userId, token) {
    const rows = await getDb()
      .update(deviceTokens)
      .set({ enabled: false, updatedAt: new Date() })
      .where(and(eq(deviceTokens.token, token), eq(deviceTokens.clerkUserId, userId)))
      .returning({ token: deviceTokens.token });
    return rows.length > 0;
  },
  async computers(userId) {
    const rows = await getDb()
      .select({ id: pcDevices.id, name: pcDevices.name, platform: pcDevices.platform, lastSeenAt: pcDevices.lastSeenAt, secretHash: pcDevices.secretHash })
      .from(pcDevices)
      .where(eq(pcDevices.clerkUserId, userId))
      .orderBy(desc(pcDevices.lastSeenAt));
    // Every sign-in on a computer gives it a device secret (pc-link.ts); none means it was signed out.
    return rows.map(({ secretHash, ...row }) => ({ ...row, signedIn: secretHash !== null }));
  },
};

export type SignedInDevices = {
  phones: { id: string; timezone: string; updatedAt: string }[];
  computers: { id: string; name: string | null; platform: string | null; online: boolean; lastSeenAt: string | null }[];
};

export async function listSignedInDevices(userId: string, online: (deviceId: string) => boolean, store: DeviceStore = deviceStore): Promise<SignedInDevices> {
  const [phones, computers] = await Promise.all([store.phones(userId), store.computers(userId)]);
  return {
    phones: phones.map((phone) => ({ id: phoneIdOf(phone.token), timezone: phone.timezone, updatedAt: phone.updatedAt.toISOString() })),
    computers: computers
      .map((computer) => ({ ...computer, online: online(computer.id) }))
      .filter((computer) => computer.signedIn || computer.online)
      .map(({ id, name, platform, online: isOnline, lastSeenAt }) => ({ id, name, platform, online: isOnline, lastSeenAt: lastSeenAt?.toISOString() ?? null })),
  };
}

/** Signs one of the user's phones out of notifications, by its id from the list; false when there's no such phone. */
export async function signOutPhone(userId: string, id: string, store: DeviceStore = deviceStore) {
  if (!/^[0-9a-f]{16}$/.test(id)) return false;
  const phone = (await store.phones(userId)).find((candidate) => phoneIdOf(candidate.token) === id);
  return phone ? store.disablePhone(userId, phone.token) : false;
}
