import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { listSignedInDevices, phoneIdOf, signOutPhone, type DeviceStore } from "./devices.js";

vi.mock("./db/client.js", () => ({ getDb: () => { throw new Error("no database in tests"); } }));

const KWAME_PHONE = "ExponentPushToken[kwame_phone_1]";
const AMA_PHONE = "ExponentPushToken[ama_phone_1]";
const SIGNED_IN_PC = "00000000-0000-4000-8000-000000000001";
const SIGNED_OUT_PC = "00000000-0000-4000-8000-000000000002";

/** Two people's phones and computers, filtered by owner as the database is. */
function store() {
  const phones = [
    { owner: "user_kwame", token: KWAME_PHONE, timezone: "Africa/Accra", updatedAt: new Date("2026-12-01T10:00:00Z"), enabled: true },
    { owner: "user_ama", token: AMA_PHONE, timezone: "Europe/London", updatedAt: new Date("2026-12-02T10:00:00Z"), enabled: true },
  ];
  const computers = [
    { owner: "user_kwame", id: SIGNED_IN_PC, name: "Kwame's laptop", platform: "win32", lastSeenAt: new Date("2026-12-03T10:00:00Z"), signedIn: true },
    { owner: "user_kwame", id: SIGNED_OUT_PC, name: "Old desktop", platform: "darwin", lastSeenAt: null, signedIn: false },
  ];
  const devices: DeviceStore = {
    phones: async (userId) => phones.filter((phone) => phone.owner === userId && phone.enabled).map(({ token, timezone, updatedAt }) => ({ token, timezone, updatedAt })),
    disablePhone: vi.fn(async (userId: string, token: string) => {
      const phone = phones.find((candidate) => candidate.owner === userId && candidate.token === token);
      if (phone) phone.enabled = false;
      return Boolean(phone);
    }),
    computers: async (userId) => computers.filter((computer) => computer.owner === userId).map(({ owner: _owner, ...computer }) => computer),
  };
  return { devices, phones };
}

describe("signed-in devices", () => {
  it("lists phones by a hash of their token and only signed-in or linked computers", async () => {
    const { devices } = store();
    const list = await listSignedInDevices("user_kwame", (id) => id === SIGNED_IN_PC, devices);
    expect(list.phones).toEqual([{ id: phoneIdOf(KWAME_PHONE), timezone: "Africa/Accra", updatedAt: "2026-12-01T10:00:00.000Z" }]);
    expect(list.computers).toEqual([{ id: SIGNED_IN_PC, name: "Kwame's laptop", platform: "win32", online: true, lastSeenAt: "2026-12-03T10:00:00.000Z" }]);
    expect(JSON.stringify(list)).not.toContain("ExponentPushToken");
  });

  it("signs out only the owner's phone", async () => {
    const { devices, phones } = store();
    expect(await signOutPhone("user_kwame", phoneIdOf(AMA_PHONE), devices)).toBe(false);
    expect(await signOutPhone("user_kwame", "not-an-id", devices)).toBe(false);
    expect(phones.every((phone) => phone.enabled)).toBe(true);
    expect(await signOutPhone("user_kwame", phoneIdOf(KWAME_PHONE), devices)).toBe(true);
    expect(phones.find((phone) => phone.token === KWAME_PHONE)?.enabled).toBe(false);
    expect((await listSignedInDevices("user_kwame", () => false, devices)).phones).toEqual([]);
  });
});

describe("device routes", () => {
  const app = (devices: DeviceStore, sub = "user_kwame") => createApp({ verifyToken: async () => ({ sub }), devices });
  const headers = { authorization: "Bearer test" };

  it("needs a signed-in person", async () => {
    const { devices } = store();
    expect((await app(devices).request("/v1/devices")).status).toBe(401);
    expect((await app(devices).request(`/v1/devices/phone/${phoneIdOf(KWAME_PHONE)}`, { method: "DELETE" })).status).toBe(401);
    expect(devices.disablePhone).not.toHaveBeenCalled();
  });

  it("returns your own devices and never a push token", async () => {
    const { devices } = store();
    const response = await app(devices, "user_ama").request("/v1/devices", { headers });
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("ExponentPushToken");
    expect(JSON.parse(text)).toEqual({ phones: [{ id: phoneIdOf(AMA_PHONE), timezone: "Europe/London", updatedAt: "2026-12-02T10:00:00.000Z" }], computers: [] });
  });

  it("won't sign out someone else's phone", async () => {
    const { devices, phones } = store();
    const other = await app(devices).request(`/v1/devices/phone/${phoneIdOf(AMA_PHONE)}`, { method: "DELETE", headers });
    expect(other.status).toBe(404);
    expect(phones.every((phone) => phone.enabled)).toBe(true);
    const own = await app(devices).request(`/v1/devices/phone/${phoneIdOf(KWAME_PHONE)}`, { method: "DELETE", headers });
    expect(own.status).toBe(200);
    expect(devices.disablePhone).toHaveBeenCalledWith("user_kwame", KWAME_PHONE);
  });
});
