import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PcRegistry, type LinkSocket } from "./pc-link.logic.js";

// The worker's check for a recently seen PC reads these rows; nothing else touches the database.
const db = vi.hoisted(() => ({ rows: [] as unknown[], reads: 0 }));
vi.mock("../db/client.js", () => ({
  getDb: () => {
    const self: Record<string, unknown> = {};
    for (const method of ["select", "from", "where", "limit"]) self[method] = () => self;
    self.then = (resolve: (value: unknown) => unknown) => {
      db.reads += 1;
      return Promise.resolve(db.rows).then(resolve);
    };
    return self;
  },
}));
vi.mock("./pc-devices.js", async (original) => ({ ...(await original<typeof import("./pc-devices.js")>()), logActivity: vi.fn(async () => {}) }));

const { canNotifyDesktop, desktopNotice, noticeLinked, PC_ACTIVE_MS } = await import("./pc-notify.js");
const { pcRegistry } = await import("./pc-link.js");
const { createApp } = await import("../app.js");

const DESK = "6f1c2b0e-4a0d-4d8e-9b3e-1f2a3b4c5d6e";
const LAPTOP = "7f1c2b0e-4a0d-4d8e-9b3e-1f2a3b4c5d6e";
const NOW = 1_000_000_000;
const message = { title: "Ada", body: "Your brief is ready.", data: { chatId: "mate_1" } };

function fakeSocket(fail = false) {
  const sent: Record<string, unknown>[] = [];
  const socket: LinkSocket & { sent: typeof sent } = {
    sent,
    send: (data) => {
      if (fail) throw new Error("closed");
      sent.push(JSON.parse(data));
    },
    close: () => {},
  };
  return socket;
}

const registry = () => new PcRegistry({ nextId: () => "id" });
let id = 0;
const nextId = () => `n${++id}`;

beforeEach(() => {
  db.rows = [];
  db.reads = 0;
  id = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a notice to the desktop app", () => {
  it("goes to each of the user's linked PCs with notifications on", () => {
    const links = registry();
    const desk = fakeSocket();
    const laptop = fakeSocket();
    const someoneElse = fakeSocket();
    links.attach(DESK, "u1", desk, false);
    links.attach(LAPTOP, "u1", laptop, false, { notify: false });
    links.attach("8f1c2b0e-4a0d-4d8e-9b3e-1f2a3b4c5d6e", "u2", someoneElse, false);

    expect(noticeLinked(links, "u1", message, NOW, nextId)).toEqual({ delivered: true, active: false });
    expect(desk.sent).toEqual([{ type: "notify", id: "n1", ...message }]);
    expect(laptop.sent).toEqual([]);
    expect(someoneElse.sent).toEqual([]);
  });

  it("is active only when a PC that got it was in use in the last 3 minutes", () => {
    const links = registry();
    links.attach(DESK, "u1", fakeSocket(), false, { activeAt: NOW - PC_ACTIVE_MS });
    expect(noticeLinked(links, "u1", message, NOW)).toEqual({ delivered: true, active: true });
    links.attach(DESK, "u1", fakeSocket(), false, { activeAt: NOW - PC_ACTIVE_MS - 1 });
    expect(noticeLinked(links, "u1", message, NOW)).toEqual({ delivered: true, active: false });
    // In use, but its notifications are off: it didn't get it, so it doesn't count.
    links.attach(DESK, "u1", fakeSocket(), false, { notify: false, activeAt: NOW });
    expect(noticeLinked(links, "u1", message, NOW)).toEqual({ delivered: false, active: false });
  });

  it("isn't delivered with no PC linked, or when the send fails", () => {
    const links = registry();
    expect(noticeLinked(links, "u1", message, NOW)).toEqual({ delivered: false, active: false });
    links.attach(DESK, "u1", fakeSocket(true), false, { activeAt: NOW });
    expect(noticeLinked(links, "u1", message, NOW)).toEqual({ delivered: false, active: false });
  });

  it("sends under the outbox row's id, and a batch's ack acknowledges each of its rows", () => {
    const links = registry();
    const desk = fakeSocket();
    links.attach(DESK, "u1", desk, false);
    noticeLinked(links, "u1", message, NOW, nextId, { id: "row_1" });
    noticeLinked(links, "u1", message, NOW, nextId, { covers: ["row_2", "row_3"] });
    expect(desk.sent.map((frame) => frame.id)).toEqual(["row_1", "n1"]);
    links.acks.ack(DESK, "n1", NOW);
    expect(["row_2", "row_3", "row_1"].map((id) => links.acks.has(DESK, id, NOW))).toEqual([true, true, false]);
  });

  it("trims a long title and body to what a PC takes", () => {
    const links = registry();
    const desk = fakeSocket();
    links.attach(DESK, "u1", desk, false);
    noticeLinked(links, "u1", { title: "t".repeat(200), body: "b".repeat(500), data: {} }, NOW);
    expect(desk.sent[0]).toMatchObject({ title: `${"t".repeat(119)}…`, body: `${"b".repeat(399)}…` });
  });

  it("uses this process's links when the user's PC is linked here", async () => {
    const desk = fakeSocket();
    vi.stubGlobal("fetch", vi.fn());
    pcRegistry.attach(DESK, "u1", desk, false, { activeAt: Date.now() });
    try {
      expect(await desktopNotice("u1", message)).toEqual({ delivered: true, active: true });
      expect(desk.sent).toHaveLength(1);
      expect(fetch).not.toHaveBeenCalled();
      expect(await canNotifyDesktop("u1")).toBe(true);
      expect(db.reads).toBe(0);
    } finally {
      pcRegistry.detach(DESK, desk);
    }
  });

  it("from the worker, asks the API only with the secret and a PC seen lately", async () => {
    const reply = vi.fn(async () => new Response(JSON.stringify({ delivered: true, active: false }), { status: 200 }));
    vi.stubGlobal("fetch", reply);

    expect(await desktopNotice("u1", message)).toEqual({ delivered: false, active: false });
    expect(reply).not.toHaveBeenCalled();

    vi.stubEnv("PC_LINK_SECRET", "s3cret");
    vi.stubEnv("API_PUBLIC_URL", "https://api.test/");
    expect(await desktopNotice("u1", message)).toEqual({ delivered: false, active: false });
    expect(reply).not.toHaveBeenCalled();

    db.rows = [{ id: DESK }];
    expect(await desktopNotice("u1", message)).toEqual({ delivered: true, active: false });
    const [url, init] = reply.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/internal/pc/notify");
    expect(init.headers).toMatchObject({ "x-mates-internal": "s3cret" });
    expect(JSON.parse(init.body as string)).toEqual({ userId: "u1", ...message });
  });

  it("never throws: an API that fails is nothing delivered", async () => {
    vi.stubEnv("PC_LINK_SECRET", "s3cret");
    db.rows = [{ id: DESK }];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("down");
    }));
    expect(await desktopNotice("u1", message)).toEqual({ delivered: false, active: false });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    expect(await desktopNotice("u1", message)).toEqual({ delivered: false, active: false });
    expect(warn).toHaveBeenCalledWith("desktop_notice_failed", expect.anything());
  });

  it("can reach a desktop seen in the last 2 minutes with notifications on", async () => {
    expect(await canNotifyDesktop("u1")).toBe(false);
    db.rows = [{ id: DESK }];
    expect(await canNotifyDesktop("u1")).toBe(true);
  });
});

describe("POST /internal/pc/notify", () => {
  const deps = { verifyToken: vi.fn(async () => ({ sub: "user_123" })), findProfile: vi.fn(async () => null) };
  const send = (headers: Record<string, string>, body: unknown) =>
    createApp(deps).request("/internal/pc/notify", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  it("refuses without the secret, even with the admin key", async () => {
    vi.stubEnv("PC_LINK_SECRET", "s3cret");
    vi.stubEnv("ADMIN_API_KEY", "admin");
    expect((await send({ "x-admin-key": "admin" }, { userId: "u1", ...message })).status).toBe(401);
    expect((await send({ "x-mates-internal": "wrong" }, { userId: "u1", ...message })).status).toBe(401);
  });

  it("checks the body, then sends to the PCs linked here", async () => {
    vi.stubEnv("PC_LINK_SECRET", "s3cret");
    const headers = { "x-mates-internal": "s3cret" };
    expect((await send(headers, { userId: "u1", title: "t".repeat(121), body: "" })).status).toBe(400);

    expect(await (await send(headers, { userId: "u1", ...message })).json()).toEqual({ delivered: false, active: false });
    const desk = fakeSocket();
    pcRegistry.attach(DESK, "u1", desk, false, { activeAt: Date.now() });
    try {
      expect(await (await send(headers, { userId: "u1", ...message })).json()).toEqual({ delivered: true, active: true });
      expect(desk.sent).toEqual([expect.objectContaining({ type: "notify", ...message })]);
    } finally {
      pcRegistry.detach(DESK, desk);
    }
  });
});
