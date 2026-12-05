import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  selects: [] as unknown[][],
  inserts: [] as unknown[][],
  executes: [] as { status: string }[][],
  writes: [] as Record<string, unknown>[],
}));

function query(kind: "select" | "insert" | "update") {
  const self: Record<string, unknown> = {};
  for (const method of ["from", "where", "orderBy", "limit", "values", "onConflictDoNothing"]) self[method] = () => self;
  self.set = (values: Record<string, unknown>) => {
    db.writes.push(values);
    return self;
  };
  self.returning = () => Promise.resolve(kind === "insert" ? db.inserts.shift() ?? [] : []);
  self.then = (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
    Promise.resolve(kind === "select" ? db.selects.shift() ?? [] : []).then(resolve, reject);
  return self;
}

vi.mock("./db/client.js", () => ({
  getDb: () => ({
    select: () => query("select"),
    insert: () => query("insert"),
    update: () => query("update"),
    execute: async () => ({ rows: db.executes.shift() ?? [] }),
  }),
}));

const desktop = vi.hoisted(() => ({
  notice: vi.fn(async () => ({ delivered: false, active: false })),
  reachable: vi.fn(async () => false),
}));
vi.mock("./pc/pc-notify.js", () => ({ desktopNotice: desktop.notice, canNotifyDesktop: desktop.reachable }));

const texting = vi.hoisted(() => ({ notice: vi.fn(async () => true), reachable: vi.fn(async () => false) }));
vi.mock("./texting/texting.js", () => ({ textNotice: texting.notice, canBeTexted: texting.reachable }));

const { pushProactiveToUser, pushToUser } = await import("./delivery.js");

const mateId = "00000000-0000-4000-8000-000000000001";
const noticeId = "00000000-0000-4000-8000-000000000002";
const token = "ExpoPushToken[device_1]";
const message = { title: "Ada", body: "Approve the booking?", data: { chatId: `mate_${mateId}` } };
const notice = {
  id: noticeId, clerkUserId: "user_1", mateId, sourceKey: "watch:watch_1:fire", title: "Watch update",
  body: "The price crossed your threshold.", data: { chatId: `mate_${mateId}` }, urgent: false, status: "queued",
  nextAttemptAt: new Date("2026-11-25T12:00:00Z"), sentAt: null, createdAt: new Date("2026-11-25T12:00:00Z"), updatedAt: new Date("2026-11-25T12:00:00Z"),
};
const noon = new Date("2026-11-25T12:00:00Z");

/** The proactive dispatcher's reads, up to its "any way to reach them" check. */
const dispatchReads = (phones: unknown[]) => db.selects.push([notice], [{ id: mateId }], [], [{ timezone: "Africa/Accra" }], phones);
const proactive = () => pushProactiveToUser({ userId: "user_1", mateId, sourceKey: notice.sourceKey, title: notice.title, body: notice.body, data: notice.data }, noon);

beforeEach(() => {
  db.selects = [];
  db.inserts = [[{ id: noticeId }]];
  db.executes = [];
  db.writes = [];
  desktop.notice.mockReset().mockResolvedValue({ delivered: false, active: false });
  desktop.reachable.mockReset().mockResolvedValue(false);
  texting.notice.mockReset().mockResolvedValue(true);
  texting.reachable.mockReset().mockResolvedValue(false);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: { status: "ok" } }), { status: 200 })));
});

afterEach(() => vi.unstubAllGlobals());

describe("the desktop app as a notification channel", () => {
  it("keeps the phone quiet while the desktop got it and is in use", async () => {
    desktop.notice.mockResolvedValue({ delivered: true, active: true });
    db.selects.push([{ token }]);

    expect(await pushToUser("user_1", message)).toBe(true);
    expect(desktop.notice).toHaveBeenCalledWith("user_1", message, undefined, {});
    expect(fetch).not.toHaveBeenCalled();
    expect(db.selects).toHaveLength(1);
  });

  it("also pushes to the phone when the desktop isn't in use", async () => {
    desktop.notice.mockResolvedValue({ delivered: true, active: false });
    db.selects.push([{ token }]);

    expect(await pushToUser("user_1", message)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("counts the desktop alone as delivered when there's no phone", async () => {
    desktop.notice.mockResolvedValue({ delivered: true, active: false });
    db.selects.push([]);

    expect(await pushToUser("user_1", message)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("pushes to the phone only with no desktop", async () => {
    db.selects.push([{ token }]);

    expect(await pushToUser("user_1", message)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);

    db.selects.push([]);
    expect(await pushToUser("user_1", message)).toBe(false);
  });

  it("doesn't text either while the desktop is in use", async () => {
    desktop.notice.mockResolvedValue({ delivered: true, active: true });
    dispatchReads([{ token }]);
    db.executes = [[{ status: "sending" }]];

    expect(await proactive()).toBe(true);
    // Under the outbox row's id, so a PC that links again later doesn't show it twice.
    expect(desktop.notice).toHaveBeenCalledWith("user_1", expect.anything(), undefined, { id: noticeId });
    expect(texting.notice).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(db.writes).toContainEqual(expect.objectContaining({ status: "sent" }));
  });

  it("still texts when the desktop isn't in use", async () => {
    desktop.notice.mockResolvedValue({ delivered: true, active: false });
    dispatchReads([{ token }]);
    db.selects.push([{ token }]);
    db.executes = [[{ status: "sending" }]];

    expect(await proactive()).toBe(true);
    expect(texting.notice).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sends to someone with only the desktop app instead of suppressing it", async () => {
    desktop.reachable.mockResolvedValue(true);
    desktop.notice.mockResolvedValue({ delivered: true, active: false });
    texting.notice.mockResolvedValue(false);
    dispatchReads([]);
    db.selects.push([]);
    db.executes = [[{ status: "sending" }]];

    expect(await proactive()).toBe(true);
    expect(desktop.reachable).toHaveBeenCalledWith("user_1");
    expect(db.writes).toContainEqual(expect.objectContaining({ status: "sent" }));
    expect(db.writes).not.toContainEqual(expect.objectContaining({ status: "suppressed" }));
  });

  it("suppresses it with no phone, no text and no desktop", async () => {
    dispatchReads([]);

    expect(await proactive()).toBe(false);
    expect(desktop.notice).not.toHaveBeenCalled();
    expect(db.writes).toContainEqual(expect.objectContaining({ status: "suppressed" }));
  });
});
