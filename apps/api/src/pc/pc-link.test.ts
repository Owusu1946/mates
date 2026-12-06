import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WSContext } from "hono/ws";
import { hashSecret } from "./pc-link.logic.js";

// The link's database calls and Clerk, faked: a PC row with its secret's hash, and the sent notices.
const store = vi.hoisted(() => ({
  row: null as { userId: string; secretHash: string | null } | null,
  notices: [] as { id: string; title: string; body: string; data: Record<string, unknown>; sentAt: Date | null }[],
}));
vi.mock("@clerk/backend", async (original) => ({
  ...(await original<typeof import("@clerk/backend")>()),
  verifyToken: vi.fn(async (token: string) => {
    if (token !== "good-token") throw new Error("bad token");
    return { sub: "user_123" };
  }),
}));
vi.mock("../env.js", async (original) => ({ ...(await original<typeof import("../env.js")>()), getEnv: () => ({ CLERK_SECRET_KEY: "sk_test" }) }));
vi.mock("./pc-devices.js", async (original) => ({
  ...(await original<typeof import("./pc-devices.js")>()),
  logActivity: vi.fn(async () => {}),
  touchDevice: vi.fn(async () => {}),
  secretOf: vi.fn(async () => store.row),
  upsertDevice: vi.fn(async (userId: string, _device: unknown, paused: boolean, extra: { secretHash?: string; requireSecretHash?: string }) => {
    if (store.row && store.row.userId !== userId) return null;
    if (extra.requireSecretHash && store.row?.secretHash !== extra.requireSecretHash) return null;
    store.row = { userId, secretHash: extra.secretHash ?? store.row?.secretHash ?? null };
    return { grants: {}, paused, activeAt: null };
  }),
  revokeDeviceSecret: vi.fn(async (userId: string) => {
    if (!store.row || store.row.userId !== userId) return false;
    store.row.secretHash = null;
    return true;
  }),
  recentSentNotices: vi.fn(async () => store.notices),
  updateDevice: vi.fn(async (userId: string, deviceId: string, update: { paused?: boolean; notify?: boolean }) => {
    if (!store.row || store.row.userId !== userId) return null;
    return { id: deviceId, paused: update.paused ?? false, notify: update.notify ?? true, grants: {} };
  }),
}));

const { pcLink, pcRegistry } = await import("./pc-link.js");
const { upsertDevice } = await import("./pc-devices.js");
const { createApp } = await import("../app.js");

const DEVICE = "6f1c2b0e-4a0d-4d8e-9b3e-1f2a3b4c5d6e";
const device = { id: DEVICE, name: "Desk" };

/** One link from a fake app: what it was sent and how it was closed. */
function connect() {
  const events = pcLink();
  const sent: Record<string, any>[] = [];
  const closes: { code?: number; reason?: string }[] = [];
  const ws = {
    send: (data: string) => void sent.push(JSON.parse(data)),
    close: (code?: number, reason?: string) => {
      closes.push({ code, reason });
      events.onClose?.(new CloseEvent("close"), ws);
    },
  } as unknown as WSContext;
  events.onOpen?.(new Event("open"), ws);
  const say = async (frame: unknown) => {
    await events.onMessage?.(new MessageEvent("message", { data: JSON.stringify(frame) }), ws);
    // Catch-up runs after ready, without being awaited.
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { sent, closes, say, end: () => events.onClose?.(new CloseEvent("close"), ws) };
}

beforeEach(() => {
  store.row = null;
  store.notices = [];
  vi.mocked(upsertDevice).mockClear();
});
afterEach(() => {
  for (const id of pcRegistry.devicesOf("user_123")) pcRegistry.close(id, 1000, { type: "pong" });
});

describe("linking with a device secret", () => {
  it("gives a new secret on each token hello, keeping only its hash", async () => {
    const first = connect();
    await first.say({ type: "hello", token: "good-token", device });
    const ready = first.sent.find((frame) => frame.type === "ready")!;
    expect(ready.deviceSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(store.row).toEqual({ userId: "user_123", secretHash: hashSecret(ready.deviceSecret) });
    expect(vi.mocked(upsertDevice).mock.calls[0]![3]).toMatchObject({ secretHash: hashSecret(ready.deviceSecret) });
    first.end();

    // Linking again with a token rotates it: the old secret stops working.
    const second = connect();
    await second.say({ type: "hello", token: "good-token", device });
    const rotated = second.sent.find((frame) => frame.type === "ready")!.deviceSecret;
    expect(rotated).not.toBe(ready.deviceSecret);
    second.end();
    const old = connect();
    await old.say({ type: "hello", deviceSecret: ready.deviceSecret, device });
    expect(old.closes).toEqual([{ code: 4401, reason: "UNAUTHORIZED" }]);
  });

  it("links with the secret and no token, without giving a new one", async () => {
    const first = connect();
    await first.say({ type: "hello", token: "good-token", device });
    const secret = first.sent.find((frame) => frame.type === "ready")!.deviceSecret;
    first.end();

    const again = connect();
    await again.say({ type: "hello", deviceSecret: secret, device });
    const ready = again.sent.find((frame) => frame.type === "ready")!;
    expect(ready).toEqual({ type: "ready", grants: {}, paused: false });
    expect(vi.mocked(upsertDevice).mock.calls.at(-1)![3]).toMatchObject({ requireSecretHash: hashSecret(secret) });
    expect(pcRegistry.online(DEVICE, "user_123")).toBe(true);
    again.end();
  });

  it("refuses a wrong secret, one for a PC with none, and a bad token", async () => {
    store.row = { userId: "user_123", secretHash: hashSecret("the-right-secret-for-this-pc") };
    const wrong = connect();
    await wrong.say({ type: "hello", deviceSecret: "a-wrong-secret-for-this-pc", device });
    expect(wrong.closes).toEqual([{ code: 4401, reason: "UNAUTHORIZED" }]);

    store.row = { userId: "user_123", secretHash: null };
    const none = connect();
    await none.say({ type: "hello", deviceSecret: "the-right-secret-for-this-pc", device });
    expect(none.closes).toEqual([{ code: 4401, reason: "UNAUTHORIZED" }]);

    const token = connect();
    await token.say({ type: "hello", token: "bad-token", device });
    expect(token.closes).toEqual([{ code: 4401, reason: "UNAUTHORIZED" }]);
    expect(pcRegistry.online(DEVICE)).toBe(false);
  });

  it("refuses a secret revoked between the check and the link", async () => {
    const secret = "a-secret-that-gets-revoked";
    store.row = { userId: "user_123", secretHash: hashSecret(secret) };
    vi.mocked(upsertDevice).mockImplementationOnce(async () => null as never);
    const link = connect();
    await link.say({ type: "hello", deviceSecret: secret, device });
    expect(link.closes).toEqual([{ code: 4401, reason: "UNAUTHORIZED" }]);
  });
});

describe("catching up on linking", () => {
  const notice = (id: string, agoMs: number) => ({ id, title: `Title ${id}`, body: "Body", data: { chatId: "mate_1" }, sentAt: new Date(Date.now() - agoMs) });

  it("sends again what this PC hasn't acknowledged, and not what it has", async () => {
    store.notices = [notice("r2", 60_000), notice("r1", 120_000)];
    const first = connect();
    await first.say({ type: "hello", token: "good-token", device });
    expect(first.sent.filter((frame) => frame.type === "notify")).toEqual([
      { type: "notify", id: "r1", title: "Title r1", body: "Body", data: { chatId: "mate_1" } },
      { type: "notify", id: "r2", title: "Title r2", body: "Body", data: { chatId: "mate_1" } },
    ]);
    await first.say({ type: "notified", id: "r1" });
    first.end();

    const second = connect();
    await second.say({ type: "hello", token: "good-token", device });
    expect(second.sent.filter((frame) => frame.type === "notify").map((frame) => frame.id)).toEqual(["r2"]);
    second.end();
  });

  it("sends nothing to a PC with notifications off", async () => {
    store.notices = [notice("r3", 1_000)];
    const link = connect();
    await link.say({ type: "hello", token: "good-token", device, notifications: false });
    expect(link.sent.filter((frame) => frame.type === "notify")).toEqual([]);
    link.end();
  });
});

describe("DELETE /v1/pc/:id/secret", () => {
  const deps = { verifyToken: vi.fn(async () => ({ sub: "user_123" })), findProfile: vi.fn(async () => null) };
  const revoke = (id: string) => createApp(deps).request(`/v1/pc/${id}/secret`, { method: "DELETE", headers: { authorization: "Bearer token" } });

  it("revokes the owner's secret and ends the live link", async () => {
    const link = connect();
    await link.say({ type: "hello", token: "good-token", device });
    const secret = link.sent.find((frame) => frame.type === "ready")!.deviceSecret;
    expect(pcRegistry.online(DEVICE, "user_123")).toBe(true);

    const response = await revoke(DEVICE);
    expect(response.status).toBe(200);
    expect(store.row?.secretHash).toBeNull();
    expect(link.closes).toEqual([{ code: 4401, reason: "UNAUTHORIZED" }]);
    expect(pcRegistry.online(DEVICE)).toBe(false);

    const again = connect();
    await again.say({ type: "hello", deviceSecret: secret, device });
    expect(again.closes).toEqual([{ code: 4401, reason: "UNAUTHORIZED" }]);
  });

  it("refuses someone else's PC, and a bad id", async () => {
    store.row = { userId: "user_other", secretHash: hashSecret("someone-elses-secret") };
    expect((await revoke(DEVICE)).status).toBe(404);
    expect(store.row.secretHash).toBe(hashSecret("someone-elses-secret"));
    expect((await revoke("not-a-uuid")).status).toBe(400);
  });

  it("needs a sign-in", async () => {
    const response = await createApp(deps).request(`/v1/pc/${DEVICE}/secret`, { method: "DELETE" });
    expect(response.status).toBe(401);
  });
});

describe("PATCH /v1/pc/:id notify", () => {
  const deps = { verifyToken: vi.fn(async () => ({ sub: "user_123" })), findProfile: vi.fn(async () => null) };
  const patch = (id: string, body: unknown) => createApp(deps).request(`/v1/pc/${id}`, { method: "PATCH", headers: { authorization: "Bearer token", "content-type": "application/json" }, body: JSON.stringify(body) });

  it("turns a linked PC's notices off and on at once", async () => {
    const link = connect();
    await link.say({ type: "hello", token: "good-token", device, notifications: true });
    expect(pcRegistry.notifyState(DEVICE)?.notify).toBe(true);

    const off = await patch(DEVICE, { notify: false });
    expect(off.status).toBe(200);
    expect((await off.json()).device).toMatchObject({ id: DEVICE, notify: false, online: true });
    expect(pcRegistry.notifyState(DEVICE)?.notify).toBe(false);

    expect((await patch(DEVICE, { notify: true })).status).toBe(200);
    expect(pcRegistry.notifyState(DEVICE)?.notify).toBe(true);
    link.end();
  });

  it("refuses someone else's PC and a switch that isn't one", async () => {
    store.row = { userId: "user_other", secretHash: null };
    expect((await patch(DEVICE, { notify: false })).status).toBe(404);
    expect((await patch(DEVICE, { notify: "no" })).status).toBe(400);
  });
});
