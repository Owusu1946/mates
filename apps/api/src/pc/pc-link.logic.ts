import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/**
 * The pure half of the PC link (pc-link.ts): the frames the desktop app may send, and the registry
 * of linked PCs with the calls waiting on each. Sockets and timers come in from outside, so the
 * rules (who may call, paused, deadlines, a PC linking again) are tested without either.
 */

export const PC_HELLO_MS = 10_000;
export const PC_CALL_TIMEOUT_MS = 20_000;
export const PC_MAX_CALL_TIMEOUT_MS = 120_000;
/** lastSeenAt is written at most this often, so pings every 25 s don't each touch the database. */
export const PC_SEEN_EVERY_MS = 60_000;
/** activeAt is written at most this often; the app says it's in use about once a minute. */
export const PC_ACTIVE_EVERY_MS = 60_000;
/** The longest notice the API sends a PC (pc-notify.ts trims to these). */
export const PC_NOTIFY_TITLE_MAX = 120;
export const PC_NOTIFY_BODY_MAX = 400;
/** On linking, notices sent this recently that the PC hasn't acknowledged are sent again. */
export const PC_REPLAY_MS = 15 * 60_000;
/** At most this many notices are sent again on linking, the newest. */
export const PC_REPLAY_MAX = 10;

/** An IANA zone name such as "Europe/London" or "Etc/GMT+1"; checked again against luxon where it's used. */
const IANA_ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/;

export type PcErrorCode = "PC_OFFLINE" | "NOT_YOURS" | "PC_PAUSED" | "PC_TIMEOUT" | "PC_FAILED" | (string & {});

/** Why a call to a PC didn't come back with a result. `code` is what callers branch on. */
export class PcError extends Error {
  readonly code: PcErrorCode;
  constructor(code: PcErrorCode, message?: string) {
    super(message ?? code);
    this.name = "PcError";
    this.code = code;
  }
}

const deviceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().max(120).optional().default(""),
  platform: z.string().trim().max(40).optional().default(""),
  appVersion: z.string().trim().max(40).optional().default(""),
  capabilities: z.array(z.string().max(60)).max(50).optional().default([]),
});

export const appFrameSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("hello"),
    // A Clerk token, or the device secret the API gave this PC on an earlier link (one is required).
    token: z.string().min(1).max(8_000).optional(),
    deviceSecret: z.string().min(16).max(200).optional(),
    device: deviceSchema,
    paused: z.boolean().optional().default(false),
    // A strange timezone is dropped rather than refusing the link.
    timezone: z.string().max(64).regex(IANA_ZONE).optional().catch(undefined),
    // This PC's own switch for notifications.
    notifications: z.boolean().optional().default(true),
  }),
  // { ok: true, result } or { ok: false, error }; one shape, since a discriminated union keys on `type` alone.
  z.object({ type: z.literal("result"), id: z.string().min(1).max(100), ok: z.boolean(), result: z.unknown().optional(), error: z.unknown().optional() }),
  z.object({ type: z.literal("state"), paused: z.boolean() }),
  z.object({ type: z.literal("ping") }),
  // The person is using this PC (input in the last few minutes); sent about once a minute.
  z.object({ type: z.literal("active") }),
  // The PC got a notice (by its id), so it isn't sent again when the PC links again.
  z.object({ type: z.literal("notified"), id: z.string().min(1).max(100) }),
]);

export type AppFrame = z.infer<typeof appFrameSchema>;
export type HelloDevice = z.infer<typeof deviceSchema>;

/** What the API sends the app. */
export type ServerFrame =
  | { type: "ready"; grants: Record<string, boolean>; paused: boolean; deviceSecret?: string }
  | { type: "grants"; grants: Record<string, boolean> }
  | { type: "call"; id: string; method: string; params: unknown }
  | { type: "paused"; paused: boolean }
  | { type: "pong" }
  | { type: "notify"; id: string; title: string; body: string; data: Record<string, unknown> }
  | { type: "error"; code: string; message: string };

/** A frame from the app, or null for anything else (not JSON, an unknown type, the wrong shape). */
export function parseAppFrame(raw: unknown): AppFrame | null {
  if (typeof raw !== "string" || raw.length > 1_000_000) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = appFrameSchema.safeParse(value);
  if (!parsed.success) return null;
  // A hello says who it is with a token or a device secret.
  if (parsed.data.type === "hello" && !parsed.data.token && !parsed.data.deviceSecret) return null;
  return parsed.data;
}

const trim = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** A notice cut to what a PC takes. */
export const noticeText = (message: { title: string; body: string; data?: Record<string, unknown> | null }) => ({
  title: trim(message.title, PC_NOTIFY_TITLE_MAX),
  body: trim(message.body, PC_NOTIFY_BODY_MAX),
  data: message.data ?? {},
});

/** A new device secret: 32 random bytes, sent to the app once and kept only as its hash. */
export const newDeviceSecret = () => randomBytes(32).toString("base64url");

/** What pc_devices keeps of a device secret. */
export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** Whether a secret matches the kept hash, compared in constant time; never with no hash. */
export function secretMatches(secret: string, hash: string | null | undefined): boolean {
  if (!hash) return false;
  const given = Buffer.from(hashSecret(secret), "hex");
  const kept = Buffer.from(hash, "hex");
  return given.length === kept.length && timingSafeEqual(given, kept);
}

export type HelloIdentity = { userId: string; viaSecret: boolean };

/**
 * Who a hello is from. A Clerk token is checked with Clerk; a device secret against the PC's row,
 * whose owner it then is. Null when neither holds (the link closes with 4401).
 */
export async function helloIdentity(
  frame: { token?: string; deviceSecret?: string; device: { id: string } },
  deps: { verifyToken(token: string): Promise<string | null>; secretOf(deviceId: string): Promise<{ userId: string; secretHash: string | null } | null> },
): Promise<HelloIdentity | null> {
  try {
    if (frame.token) {
      const userId = await deps.verifyToken(frame.token);
      return userId ? { userId, viaSecret: false } : null;
    }
    if (!frame.deviceSecret) return null;
    const row = await deps.secretOf(frame.device.id);
    return row && secretMatches(frame.deviceSecret, row.secretHash) ? { userId: row.userId, viaSecret: true } : null;
  } catch {
    return null;
  }
}

export type SentNotice = { id: string; title: string; body: string; data: Record<string, unknown>; sentAt: Date | null };

/** The notices to send a PC again on linking: sent in the last 15 minutes, not acknowledged, oldest first. */
export function replayable(rows: readonly SentNotice[], acked: (id: string) => boolean, now: number): SentNotice[] {
  return rows
    .filter((row) => row.sentAt && now - row.sentAt.getTime() <= PC_REPLAY_MS && !acked(row.id))
    .sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime())
    .slice(0, PC_REPLAY_MAX)
    .reverse();
}

/**
 * The notices each PC said it got, for PC_REPLAY_MS, in this process's memory. A restart forgets
 * them, so one recent notice may show again; the app drops ids it has already shown. A notice
 * that stands for several outbox rows (a batch of results) covers them: its ack acknowledges each.
 */
export class NoticeAcks {
  private readonly acked = new Map<string, Map<string, number>>();
  private readonly covers = new Map<string, { ids: string[]; at: number }>();
  private prunedAt = 0;

  cover(id: string, ids: readonly string[], now: number) {
    this.prune(now);
    if (ids.length) this.covers.set(id, { ids: [...ids], at: now });
  }

  ack(deviceId: string, id: string, now: number) {
    this.prune(now);
    let seen = this.acked.get(deviceId);
    if (!seen) this.acked.set(deviceId, (seen = new Map()));
    for (const each of [id, ...(this.covers.get(id)?.ids ?? [])]) {
      seen.delete(each);
      seen.set(each, now);
    }
    // A PC never needs more than a window's worth; the oldest go first.
    while (seen.size > 500) seen.delete(seen.keys().next().value!);
  }

  has(deviceId: string, id: string, now: number) {
    const at = this.acked.get(deviceId)?.get(id);
    return at !== undefined && now - at <= PC_REPLAY_MS;
  }

  private prune(now: number) {
    if (now - this.prunedAt < 60_000) return;
    this.prunedAt = now;
    for (const [id, cover] of this.covers) if (now - cover.at > PC_REPLAY_MS) this.covers.delete(id);
    for (const [deviceId, seen] of this.acked) {
      for (const [id, at] of seen) if (now - at > PC_REPLAY_MS) seen.delete(id);
      if (!seen.size) this.acked.delete(deviceId);
    }
  }
}

/** A failed result's error as a PcError: a CODE_LIKE string keeps its code, anything else is PC_FAILED. */
export function errorFromApp(error: unknown): PcError {
  const text = typeof error === "string" ? error : error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "";
  const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : text;
  if (/^[A-Z][A-Z0-9_]{1,40}$/.test(code)) return new PcError(code, text || code);
  return new PcError("PC_FAILED", text.slice(0, 200) || "The PC couldn't do that.");
}

/** The note kept in pc_activity: short, and never params (they may hold typed text). */
export function activityDetail(outcome: { ok: true } | { ok: false; error: unknown }): string | null {
  if (outcome.ok) return null;
  const error = outcome.error;
  return (error instanceof PcError ? error.code : error instanceof Error ? error.message : String(error)).slice(0, 120);
}

/** Whether lastSeenAt is old enough to write again. */
export const seenDue = (last: number, now: number) => now - last >= PC_SEEN_EVERY_MS;

/** A call's deadline, kept within sane limits whatever the caller asked. */
export const clampTimeout = (ms: number | undefined) => Math.min(PC_MAX_CALL_TIMEOUT_MS, Math.max(1_000, Math.round(ms ?? PC_CALL_TIMEOUT_MS)));

/** The socket as the registry needs it. */
export type LinkSocket = { send(data: string): void; close(code?: number, reason?: string): void };

type Pending = { resolve(value: unknown): void; reject(error: PcError): void; timer: unknown };
type Link = { socket: LinkSocket; userId: string; paused: boolean; notify: boolean; activeAt: number; pending: Map<string, Pending> };

export type RegistryClock = {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
};

export type CallLog = { userId: string; deviceId: string; method: string; ok: boolean; detail: string | null };

/**
 * Linked PCs in this process: device id → its socket, owner, paused, and the calls waiting on it.
 * Calls never wait forever: each has a deadline, and a PC that goes or links again fails its calls.
 */
export class PcRegistry {
  private readonly links = new Map<string, Link>();
  /** What each PC said it got, kept across its links. */
  readonly acks = new NoticeAcks();
  private readonly clock: RegistryClock;
  private readonly nextId: () => string;
  private readonly log: (entry: CallLog) => void;

  constructor(options: { clock?: RegistryClock; nextId?: () => string; log?: (entry: CallLog) => void } = {}) {
    this.clock = options.clock ?? { setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>) };
    this.nextId = options.nextId ?? (() => crypto.randomUUID());
    this.log = options.log ?? (() => {});
  }

  /** The PC said hello: it's linked on this socket. A socket it linked on before is closed, its calls failed. */
  attach(deviceId: string, userId: string, socket: LinkSocket, paused: boolean, options: { notify?: boolean; activeAt?: number } = {}) {
    const old = this.links.get(deviceId);
    this.links.set(deviceId, { socket, userId, paused, notify: options.notify ?? true, activeAt: options.activeAt ?? 0, pending: new Map() });
    if (old && old.socket !== socket) {
      this.failAll(old, new PcError("PC_OFFLINE", "The PC linked again."));
      try {
        old.socket.close(4000, "Replaced");
      } catch {
        // Already gone.
      }
    }
  }

  /** The socket closed: the PC is offline if it was its current one, and its calls fail. */
  detach(deviceId: string, socket: LinkSocket) {
    const link = this.links.get(deviceId);
    if (!link || link.socket !== socket) return;
    this.links.delete(deviceId);
    this.failAll(link, new PcError("PC_OFFLINE", "The PC went offline."));
  }

  /** A result from the PC, for a call made on that same socket. */
  settle(deviceId: string, socket: LinkSocket, frame: Extract<AppFrame, { type: "result" }>) {
    const link = this.links.get(deviceId);
    if (!link || link.socket !== socket) return;
    const pending = link.pending.get(frame.id);
    if (!pending) return;
    link.pending.delete(frame.id);
    this.clock.clearTimeout(pending.timer);
    if (frame.ok) pending.resolve(frame.result ?? null);
    else pending.reject(errorFromApp(frame.error));
  }

  setPaused(deviceId: string, paused: boolean) {
    const link = this.links.get(deviceId);
    if (link) link.paused = paused;
  }

  /** The PC's notifications switch changed (PATCH /v1/pc/:id): notices follow it at once. */
  setNotify(deviceId: string, notify: boolean) {
    const link = this.links.get(deviceId);
    if (link) link.notify = notify;
  }

  /** The PC said the person is using it. */
  markActive(deviceId: string, at: number) {
    const link = this.links.get(deviceId);
    if (link) link.activeAt = Math.max(link.activeAt, at);
  }

  /** The user's PCs linked here. */
  devicesOf(userId: string): string[] {
    return [...this.links].filter(([, link]) => link.userId === userId).map(([deviceId]) => deviceId);
  }

  /** Whether a linked PC takes notifications, and when it was last in use (0 when not since linking). */
  notifyState(deviceId: string): { notify: boolean; activeAt: number } | null {
    const link = this.links.get(deviceId);
    return link ? { notify: link.notify, activeAt: link.activeAt } : null;
  }

  /** Whether the PC is linked here; with a user, also that it's theirs. */
  online(deviceId: string, userId?: string) {
    const link = this.links.get(deviceId);
    return Boolean(link && (userId === undefined || link.userId === userId));
  }

  /** Ends a PC's link (its secret was revoked): it's told why, then closed; its close detaches it. */
  close(deviceId: string, code: number, frame: ServerFrame) {
    const link = this.links.get(deviceId);
    if (!link) return false;
    try {
      link.socket.send(JSON.stringify(frame));
    } catch {
      // Going anyway.
    }
    try {
      link.socket.close(code, frame.type === "error" ? frame.code : undefined);
    } catch {
      // Already gone.
    }
    return true;
  }

  /** Sends a frame to a linked PC; false when it isn't linked here. */
  send(deviceId: string, frame: ServerFrame) {
    const link = this.links.get(deviceId);
    if (!link) return false;
    try {
      link.socket.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  }

  /** Asks the PC to do something and waits for its answer, up to the deadline. */
  call(userId: string, deviceId: string, method: string, params: unknown, timeoutMs = PC_CALL_TIMEOUT_MS): Promise<unknown> {
    const done = (ok: boolean, detail: string | null) => {
      try {
        this.log({ userId, deviceId, method, ok, detail });
      } catch {
        // Logging never fails a call.
      }
    };
    const link = this.links.get(deviceId);
    const refuse = (error: PcError) => {
      // A device that isn't theirs isn't logged against it: the row would point at someone else's PC.
      if (error.code !== "NOT_YOURS" && error.code !== "PC_OFFLINE") done(false, error.code);
      return Promise.reject(error);
    };
    if (!link) return refuse(new PcError("PC_OFFLINE", "The PC isn't linked."));
    if (link.userId !== userId) return refuse(new PcError("NOT_YOURS", "That PC belongs to someone else."));
    if (link.paused) return refuse(new PcError("PC_PAUSED", "The PC is paused."));
    const id = this.nextId();
    return new Promise<unknown>((resolve, reject) => {
      const timer = this.clock.setTimeout(() => {
        if (!link.pending.delete(id)) return;
        reject(new PcError("PC_TIMEOUT", "The PC didn't answer in time."));
      }, timeoutMs);
      link.pending.set(id, { resolve, reject, timer });
      try {
        link.socket.send(JSON.stringify({ type: "call", id, method, params: params ?? null } satisfies ServerFrame));
      } catch {
        link.pending.delete(id);
        this.clock.clearTimeout(timer);
        reject(new PcError("PC_OFFLINE", "The PC went offline."));
      }
    }).then(
      (result) => {
        done(true, null);
        return result;
      },
      (error: PcError) => {
        done(false, activityDetail({ ok: false, error }));
        throw error;
      },
    );
  }

  private failAll(link: Link, error: PcError) {
    for (const pending of link.pending.values()) {
      this.clock.clearTimeout(pending.timer);
      pending.reject(error);
    }
    link.pending.clear();
  }
}
