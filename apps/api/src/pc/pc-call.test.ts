import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { internalAuthorized } from "./pc-call.js";
import { pcRegistry } from "./pc-link.js";

// Never the database: the activity log is checked in pc-link.logic.test.ts.
vi.mock("./pc-devices.js", async (original) => ({ ...(await original<typeof import("./pc-devices.js")>()), logActivity: vi.fn(async () => {}) }));

const DEVICE = "6f1c2b0e-4a0d-4d8e-9b3e-1f2a3b4c5d6e";
const deps = { verifyToken: vi.fn(async () => ({ sub: "user_123" })), findProfile: vi.fn(async () => null) };

describe("worker → API → PC", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("lets in only the exact PC_LINK_SECRET, and nobody when it isn't set", () => {
    expect(internalAuthorized("s3cret", "s3cret")).toBe(true);
    expect(internalAuthorized("s3cre", "s3cret")).toBe(false);
    expect(internalAuthorized(undefined, "s3cret")).toBe(false);
    expect(internalAuthorized("anything", undefined)).toBe(false);
    expect(internalAuthorized("", "")).toBe(false);
  });

  it("refuses the internal call without the secret, even with the admin key", async () => {
    vi.stubEnv("PC_LINK_SECRET", "s3cret");
    vi.stubEnv("ADMIN_API_KEY", "admin");
    const app = createApp(deps);
    const body = JSON.stringify({ userId: "user_123", method: "info", params: {} });
    const response = await app.request(`/internal/pc/${DEVICE}/call`, { method: "POST", headers: { "content-type": "application/json", "x-admin-key": "admin" }, body });
    expect(response.status).toBe(401);
  });

  it("answers PC_OFFLINE for a PC that isn't linked, and passes the PC's result through", async () => {
    vi.stubEnv("PC_LINK_SECRET", "s3cret");
    const app = createApp(deps);
    const headers = { "content-type": "application/json", "x-mates-internal": "s3cret" };
    const call = (userId: string) => app.request(`/internal/pc/${DEVICE}/call`, { method: "POST", headers, body: JSON.stringify({ userId, method: "info", params: {} }) });

    const offline = await call("user_123");
    expect(offline.status).toBe(409);
    expect(await offline.json()).toMatchObject({ ok: false, code: "PC_OFFLINE" });

    const socket = {
      send: (data: string) => {
        const frame = JSON.parse(data) as { id: string };
        queueMicrotask(() => pcRegistry.settle(DEVICE, socket, { type: "result", id: frame.id, ok: true, result: { name: "Desk" } }));
      },
      close: () => {},
    };
    pcRegistry.attach(DEVICE, "user_123", socket, false);
    try {
      const linked = await call("user_123");
      expect(await linked.json()).toEqual({ ok: true, result: { name: "Desk" } });
      const someoneElse = await call("user_456");
      expect(someoneElse.status).toBe(403);
    } finally {
      pcRegistry.detach(DEVICE, socket);
    }
  });

  it("checks the body before calling", async () => {
    vi.stubEnv("PC_LINK_SECRET", "s3cret");
    const app = createApp(deps);
    const response = await app.request(`/internal/pc/not-a-uuid/call`, { method: "POST", headers: { "content-type": "application/json", "x-mates-internal": "s3cret" }, body: JSON.stringify({ userId: "u", method: "info" }) });
    expect(response.status).toBe(400);
  });
});
