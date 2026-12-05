import { describe, expect, it } from "vitest";
import { activityDetail, clampTimeout, errorFromApp, parseAppFrame, PcError, PcRegistry, seenDue, type CallLog, type LinkSocket } from "./pc-link.logic.js";

const DEVICE = "6f1c2b0e-4a0d-4d8e-9b3e-1f2a3b4c5d6e";

/** A clock whose timers run only when told to. */
function fakeClock() {
  let next = 0;
  const timers = new Map<number, { run: () => void; ms: number }>();
  return {
    timers,
    setTimeout: (run: () => void, ms: number) => {
      timers.set(++next, { run, ms });
      return next;
    },
    clearTimeout: (timer: unknown) => void timers.delete(timer as number),
    fire() {
      for (const [id, timer] of [...timers]) {
        timers.delete(id);
        timer.run();
      }
    },
  };
}

function fakeSocket() {
  const sent: unknown[] = [];
  const closes: { code?: number; reason?: string }[] = [];
  const socket: LinkSocket & { sent: unknown[]; closes: typeof closes } = {
    sent,
    closes,
    send: (data) => void sent.push(JSON.parse(data)),
    close: (code, reason) => void closes.push({ code, reason }),
  };
  return socket;
}

function setup() {
  const clock = fakeClock();
  const logs: CallLog[] = [];
  let id = 0;
  const registry = new PcRegistry({ clock, nextId: () => `call-${++id}`, log: (entry) => logs.push(entry) });
  return { clock, logs, registry };
}

const codeOf = (promise: Promise<unknown>) => promise.then(() => "resolved", (error: PcError) => error.code);

describe("PC link frames", () => {
  it("reads a hello with the device, filling what's optional", () => {
    const frame = parseAppFrame(JSON.stringify({ type: "hello", token: "t", device: { id: DEVICE, name: "Desk", platform: "win32", appVersion: "0.1.0", capabilities: [] }, paused: true }));
    expect(frame).toEqual({ type: "hello", token: "t", device: { id: DEVICE, name: "Desk", platform: "win32", appVersion: "0.1.0", capabilities: [] }, paused: true, notifications: true });
    expect(parseAppFrame(JSON.stringify({ type: "hello", token: "t", device: { id: DEVICE } }))).toMatchObject({ paused: false, device: { name: "", capabilities: [] } });
  });

  it("reads the hello's timezone and notifications switch, dropping a strange timezone", () => {
    const hello = (extra: Record<string, unknown>) => parseAppFrame(JSON.stringify({ type: "hello", token: "t", device: { id: DEVICE }, ...extra }));
    expect(hello({ timezone: "Europe/London", notifications: false })).toMatchObject({ timezone: "Europe/London", notifications: false });
    expect(hello({ timezone: "America/Argentina/Buenos_Aires" })).toMatchObject({ timezone: "America/Argentina/Buenos_Aires", notifications: true });
    expect(hello({ timezone: "Etc/GMT+1" })).toMatchObject({ timezone: "Etc/GMT+1" });
    expect(hello({})).toMatchObject({ type: "hello", notifications: true });
    expect(hello({})).not.toHaveProperty("timezone", expect.anything());
    for (const timezone of ["../etc/passwd", "Europe/London; DROP", "x".repeat(65), 42]) {
      const frame = hello({ timezone });
      expect(frame?.type).toBe("hello");
      expect(frame && "timezone" in frame ? frame.timezone : undefined).toBeUndefined();
    }
    expect(hello({ notifications: "yes" })).toBeNull();
  });

  it("reads the active frame", () => {
    expect(parseAppFrame(JSON.stringify({ type: "active" }))).toEqual({ type: "active" });
  });

  it("reads results, state and pings", () => {
    expect(parseAppFrame(JSON.stringify({ type: "result", id: "c1", ok: true, result: { a: 1 } }))).toEqual({ type: "result", id: "c1", ok: true, result: { a: 1 } });
    expect(parseAppFrame(JSON.stringify({ type: "result", id: "c1", ok: false, error: "UNKNOWN_METHOD" }))).toMatchObject({ ok: false, error: "UNKNOWN_METHOD" });
    expect(parseAppFrame(JSON.stringify({ type: "state", paused: true }))).toEqual({ type: "state", paused: true });
    expect(parseAppFrame(JSON.stringify({ type: "ping" }))).toEqual({ type: "ping" });
  });

  it("refuses anything else", () => {
    expect(parseAppFrame("not json")).toBeNull();
    expect(parseAppFrame(new ArrayBuffer(4))).toBeNull();
    expect(parseAppFrame(JSON.stringify({ type: "hello", token: "t", device: { id: "not-a-uuid" } }))).toBeNull();
    expect(parseAppFrame(JSON.stringify({ type: "hello", device: { id: DEVICE } }))).toBeNull();
    expect(parseAppFrame(JSON.stringify({ type: "state" }))).toBeNull();
    expect(parseAppFrame(JSON.stringify({ type: "call", id: "1", method: "info" }))).toBeNull();
  });

  it("keeps the PC's error codes and hides everything else behind PC_FAILED", () => {
    expect(errorFromApp("UNKNOWN_METHOD").code).toBe("UNKNOWN_METHOD");
    expect(errorFromApp({ code: "PC_PAUSED", message: "Paused" })).toMatchObject({ code: "PC_PAUSED", message: "Paused" });
    expect(errorFromApp("something broke").code).toBe("PC_FAILED");
    expect(errorFromApp(undefined).code).toBe("PC_FAILED");
  });

  it("keeps activity notes short and free of params", () => {
    expect(activityDetail({ ok: true })).toBeNull();
    expect(activityDetail({ ok: false, error: new PcError("PC_TIMEOUT") })).toBe("PC_TIMEOUT");
    expect(activityDetail({ ok: false, error: new Error("x".repeat(500)) })).toHaveLength(120);
  });

  it("writes lastSeenAt once a minute and keeps deadlines sane", () => {
    expect(seenDue(0, 59_999)).toBe(false);
    expect(seenDue(0, 60_000)).toBe(true);
    expect(clampTimeout(undefined)).toBe(20_000);
    expect(clampTimeout(5)).toBe(1_000);
    expect(clampTimeout(10 * 60_000)).toBe(120_000);
  });
});

describe("PC registry", () => {
  it("sends a call and resolves with the PC's result, logging it", async () => {
    const { registry, logs } = setup();
    const socket = fakeSocket();
    registry.attach(DEVICE, "u1", socket, false);
    const call = registry.call("u1", DEVICE, "info", { a: 1 });
    expect(socket.sent).toEqual([{ type: "call", id: "call-1", method: "info", params: { a: 1 } }]);
    registry.settle(DEVICE, socket, { type: "result", id: "call-1", ok: true, result: { name: "Desk" } });
    await expect(call).resolves.toEqual({ name: "Desk" });
    expect(logs).toEqual([{ userId: "u1", deviceId: DEVICE, method: "info", ok: true, detail: null }]);
  });

  it("rejects with the PC's error", async () => {
    const { registry, logs } = setup();
    const socket = fakeSocket();
    registry.attach(DEVICE, "u1", socket, false);
    const call = registry.call("u1", DEVICE, "nope", null);
    registry.settle(DEVICE, socket, { type: "result", id: "call-1", ok: false, error: "UNKNOWN_METHOD" });
    expect(await codeOf(call)).toBe("UNKNOWN_METHOD");
    expect(logs[0]).toMatchObject({ ok: false, detail: "UNKNOWN_METHOD" });
  });

  it("times out a call the PC never answers, and ignores a late answer", async () => {
    const { registry, clock } = setup();
    const socket = fakeSocket();
    registry.attach(DEVICE, "u1", socket, false);
    const call = registry.call("u1", DEVICE, "info", null, 5_000);
    expect([...clock.timers.values()][0]?.ms).toBe(5_000);
    clock.fire();
    expect(await codeOf(call)).toBe("PC_TIMEOUT");
    registry.settle(DEVICE, socket, { type: "result", id: "call-1", ok: true, result: 1 });
  });

  it("refuses a PC that isn't linked, or isn't the caller's", async () => {
    const { registry, logs } = setup();
    expect(await codeOf(registry.call("u1", DEVICE, "info", null))).toBe("PC_OFFLINE");
    const socket = fakeSocket();
    registry.attach(DEVICE, "u1", socket, false);
    expect(await codeOf(registry.call("u2", DEVICE, "info", null))).toBe("NOT_YOURS");
    expect(socket.sent).toEqual([]);
    expect(registry.online(DEVICE)).toBe(true);
    expect(registry.online(DEVICE, "u2")).toBe(false);
    expect(logs).toEqual([]);
  });

  it("refuses a paused PC until it's resumed", async () => {
    const { registry } = setup();
    const socket = fakeSocket();
    registry.attach(DEVICE, "u1", socket, true);
    expect(await codeOf(registry.call("u1", DEVICE, "info", null))).toBe("PC_PAUSED");
    expect(socket.sent).toEqual([]);
    registry.setPaused(DEVICE, false);
    void registry.call("u1", DEVICE, "info", null).catch(() => undefined);
    expect(socket.sent).toHaveLength(1);
  });

  it("replaces the socket when the PC says hello again, failing the old one's calls", async () => {
    const { registry } = setup();
    const first = fakeSocket();
    const second = fakeSocket();
    registry.attach(DEVICE, "u1", first, false);
    const call = registry.call("u1", DEVICE, "info", null);
    registry.attach(DEVICE, "u1", second, false);
    expect(await codeOf(call)).toBe("PC_OFFLINE");
    expect(first.closes).toEqual([{ code: 4000, reason: "Replaced" }]);
    // The old socket closing afterwards doesn't take the new link down.
    registry.detach(DEVICE, first);
    expect(registry.online(DEVICE)).toBe(true);
    void registry.call("u1", DEVICE, "ping", null).catch(() => undefined);
    expect(second.sent).toHaveLength(1);
  });

  it("fails waiting calls when the PC goes offline", async () => {
    const { registry, clock } = setup();
    const socket = fakeSocket();
    registry.attach(DEVICE, "u1", socket, false);
    const call = registry.call("u1", DEVICE, "info", null);
    registry.detach(DEVICE, socket);
    expect(await codeOf(call)).toBe("PC_OFFLINE");
    expect(registry.online(DEVICE)).toBe(false);
    expect(clock.timers.size).toBe(0);
  });

  it("sends frames only to a linked PC", () => {
    const { registry } = setup();
    expect(registry.send(DEVICE, { type: "paused", paused: true })).toBe(false);
    const socket = fakeSocket();
    registry.attach(DEVICE, "u1", socket, false);
    expect(registry.send(DEVICE, { type: "paused", paused: true })).toBe(true);
    expect(socket.sent).toEqual([{ type: "paused", paused: true }]);
  });

  it("lists a user's linked PCs, and only theirs", () => {
    const { registry } = setup();
    const other = "7f1c2b0e-4a0d-4d8e-9b3e-1f2a3b4c5d6e";
    const third = "8f1c2b0e-4a0d-4d8e-9b3e-1f2a3b4c5d6e";
    expect(registry.devicesOf("u1")).toEqual([]);
    registry.attach(DEVICE, "u1", fakeSocket(), false);
    registry.attach(other, "u2", fakeSocket(), false);
    const socket = fakeSocket();
    registry.attach(third, "u1", socket, false);
    expect(registry.devicesOf("u1")).toEqual([DEVICE, third]);
    expect(registry.devicesOf("u2")).toEqual([other]);
    registry.detach(third, socket);
    expect(registry.devicesOf("u1")).toEqual([DEVICE]);
  });

  it("keeps each PC's notifications switch and when it was last in use", () => {
    const { registry } = setup();
    expect(registry.notifyState(DEVICE)).toBeNull();
    registry.attach(DEVICE, "u1", fakeSocket(), false);
    expect(registry.notifyState(DEVICE)).toEqual({ notify: true, activeAt: 0 });
    registry.markActive(DEVICE, 5_000);
    registry.markActive(DEVICE, 4_000);
    expect(registry.notifyState(DEVICE)).toEqual({ notify: true, activeAt: 5_000 });
    registry.attach(DEVICE, "u1", fakeSocket(), false, { notify: false, activeAt: 9_000 });
    expect(registry.notifyState(DEVICE)).toEqual({ notify: false, activeAt: 9_000 });
  });
});
