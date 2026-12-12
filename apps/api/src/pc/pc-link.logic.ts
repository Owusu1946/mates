import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";


export const PC_HELLO_MS = 10_000;
export const PC_CALL_TIMEOUT_MS = 20_000;
export const PC_MAX_CALL_TIMEOUT_MS = 120_000;
export const PC_SEEN_EVERY_MS = 60_000;
export const PC_ACTIVE_EVERY_MS = 60_000;
export const PC_NOTIFY_TITLE_MAX = 120;
export const PC_NOTIFY_BODY_MAX = 400;
export const PC_REPLAY_MS = 15 * 60_000;
export const PC_REPLAY_MAX = 10;

const IANA_ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/;

export type PcErrorCode = "PC_OFFLINE" | "NOT_YOURS" | "PC_PAUSED" | "PC_TIMEOUT" | "PC_FAILED" | (string & {});

export class PcError extends Error {
  readonly code: PcErrorCode;
  constructor(code: PcErrorCode, message?: string) {
    super(message ?? code);
    this.name = "PcError";
    this.code = code;
  }
}

/** "owner/name", as GitHub writes it. */
// Neither part may be only dots: "../etc" is a path, not a repo.
const repoName = z.string().max(200).regex(/^(?!\.+\/)[\w.-]+\/(?!\.+$)[\w.-]+$/);
const codeRepos = z.array(repoName).max(100);

/**
 * What a run on this computer reports (apps/desktop's code host): timeline rows as they change, a
 * line for the card, and how it ends. The API opens the pull request, so a push is reported, not done.
 */
const codeOutcome = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("pushed"),
    onBranch: z.boolean(),
    stat: z.string().max(20_000),
    coderNotes: z.string().max(20_000),
    checks: z.array(z.object({ name: z.string().max(60), command: z.string().max(500), passed: z.boolean(), output: z.string().max(4_000) })).max(20),
    notes: z.array(z.object({ kind: z.enum(["already_failing", "still_failing", "warning", "install_failed", "out_of_time"]), text: z.string().max(500) })).max(20),
    outOfTime: z.boolean(),
    failing: z.boolean(),
  }),
  // A folder's change stays in the folder: nothing to push or open.
  z.object({
    kind: z.literal("saved"),
    stat: z.string().max(20_000),
    coderNotes: z.string().max(20_000),
    checks: z.array(z.object({ name: z.string().max(60), command: z.string().max(500), passed: z.boolean(), output: z.string().max(4_000) })).max(20),
    notes: z.array(z.object({ kind: z.enum(["already_failing", "still_failing", "warning", "install_failed", "out_of_time"]), text: z.string().max(500) })).max(20),
  }),
  z.object({ kind: z.literal("failed"), error: z.string().max(1_000), notes: z.array(z.object({ kind: z.enum(["already_failing", "still_failing", "warning", "install_failed", "out_of_time"]), text: z.string().max(500) })).max(20) }),
  z.object({ kind: z.literal("cancelled") }),
]);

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
    token: z.string().min(1).max(8_000).optional(),
    deviceSecret: z.string().min(16).max(200).optional(),
    device: deviceSchema,
    paused: z.boolean().optional().default(false),
    timezone: z.string().max(64).regex(IANA_ZONE).optional().catch(undefined),
    notifications: z.boolean().optional().default(true),
    codeRepos: codeRepos.optional().default([]),
  }),
  // { ok: true, result } or { ok: false, error }; one shape, since a discriminated union keys on `type` alone.
  z.object({ type: z.literal("result"), id: z.string().min(1).max(100), ok: z.boolean(), result: z.unknown().optional(), error: z.unknown().optional() }),
  z.object({ type: z.literal("state"), paused: z.boolean() }),
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("active") }),
  z.object({ type: z.literal("notified"), id: z.string().min(1).max(100) }),
  // You linked or unlinked a repo on this computer.
  z.object({ type: z.literal("repos"), codeRepos }),
  z.object({
    type: z.literal("code"),
    runId: z.string().uuid(),
    items: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
    activity: z.string().max(300).optional(),
    status: z.enum(["cloning", "coding", "checking", "pushing"]).optional(),
    checks: z.array(z.object({ name: z.string().max(60), command: z.string().max(500), passed: z.boolean(), output: z.string().max(4_000) })).max(20).optional(),
    outcome: codeOutcome.optional(),
  }),
]);

export type CodeOutcome = z.infer<typeof codeOutcome>;

export type AppFrame = z.infer<typeof appFrameSchema>;
export type HelloDevice = z.infer<typeof deviceSchema>;

export type ServerFrame =
  | { type: "ready"; grants: Record<string, boolean>; paused: boolean; deviceSecret?: string }
  | { type: "grants"; grants: Record<string, boolean> }
  | { type: "call"; id: string; method: string; params: unknown }
  | { type: "paused"; paused: boolean }
  | { type: "pong" }
  | { type: "notify"; id: string; title: string; body: string; data: Record<string, unknown> }
  | { type: "error"; code: string; message: string };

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
  if (parsed.data.type === "hello" && !parsed.data.token && !parsed.data.deviceSecret) return null;
  return parsed.data;
}

const trim = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

export const noticeText = (message: { title: string; body: string; data?: Record<string, unknown> | null }) => ({
  title: trim(message.title, PC_NOTIFY_TITLE_MAX),
  body: trim(message.body, PC_NOTIFY_BODY_MAX),
  data: message.data ?? {},
});

export const newDeviceSecret = () => randomBytes(32).toString("base64url");

export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

export function secretMatches(secret: string, hash: string | null | undefined): boolean {
  if (!hash) return false;
  const given = Buffer.from(hashSecret(secret), "hex");
  const kept = Buffer.from(hash, "hex");
  return given.length === kept.length && timingSafeEqual(given, kept);
}

export type HelloIdentity = { userId: string; viaSecret: boolean };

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

export function replayable(rows: readonly SentNotice[], acked: (id: string) => boolean, now: number): SentNotice[] {
  return rows
    .filter((row) => row.sentAt && now - row.sentAt.getTime() <= PC_REPLAY_MS && !acked(row.id))
    .sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime())
    .slice(0, PC_REPLAY_MAX)
    .reverse();
}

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

export function errorFromApp(error: unknown): PcError {
  const text = typeof error === "string" ? error : error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "";
  const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : text;
  if (/^[A-Z][A-Z0-9_]{1,40}$/.test(code)) return new PcError(code, text || code);
  return new PcError("PC_FAILED", text.slice(0, 200) || "The PC couldn't do that.");
}

export function activityDetail(outcome: { ok: true } | { ok: false; error: unknown }): string | null {
  if (outcome.ok) return null;
  const error = outcome.error;
  return (error instanceof PcError ? error.code : error instanceof Error ? error.message : String(error)).slice(0, 120);
}

export const seenDue = (last: number, now: number) => now - last >= PC_SEEN_EVERY_MS;

export const clampTimeout = (ms: number | undefined) => Math.min(PC_MAX_CALL_TIMEOUT_MS, Math.max(1_000, Math.round(ms ?? PC_CALL_TIMEOUT_MS)));

export type LinkSocket = { send(data: string): void; close(code?: number, reason?: string): void };

type Pending = { resolve(value: unknown): void; reject(error: PcError): void; timer: unknown };
type Link = { socket: LinkSocket; userId: string; paused: boolean; notify: boolean; activeAt: number; pending: Map<string, Pending> };

export type RegistryClock = {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
};

export type CallLog = { userId: string; deviceId: string; method: string; ok: boolean; detail: string | null };

export class PcRegistry {
  private readonly links = new Map<string, Link>();
  readonly acks = new NoticeAcks();
  private readonly clock: RegistryClock;
  private readonly nextId: () => string;
  private readonly log: (entry: CallLog) => void;

  constructor(options: { clock?: RegistryClock; nextId?: () => string; log?: (entry: CallLog) => void } = {}) {
    this.clock = options.clock ?? { setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>) };
    this.nextId = options.nextId ?? (() => crypto.randomUUID());
    this.log = options.log ?? (() => {});
  }

  attach(deviceId: string, userId: string, socket: LinkSocket, paused: boolean, options: { notify?: boolean; activeAt?: number } = {}) {
    const old = this.links.get(deviceId);
    this.links.set(deviceId, { socket, userId, paused, notify: options.notify ?? true, activeAt: options.activeAt ?? 0, pending: new Map() });
    if (old && old.socket !== socket) {
      this.failAll(old, new PcError("PC_OFFLINE", "The PC linked again."));
      try {
        old.socket.close(4000, "Replaced");
      } catch {
      }
    }
  }

  detach(deviceId: string, socket: LinkSocket) {
    const link = this.links.get(deviceId);
    if (!link || link.socket !== socket) return;
    this.links.delete(deviceId);
    this.failAll(link, new PcError("PC_OFFLINE", "The PC went offline."));
  }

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


  setNotify(deviceId: string, notify: boolean) {
    const link = this.links.get(deviceId);
    if (link) link.notify = notify;
  }


  markActive(deviceId: string, at: number) {
    const link = this.links.get(deviceId);
    if (link) link.activeAt = Math.max(link.activeAt, at);
  }

  devicesOf(userId: string): string[] {
    return [...this.links].filter(([, link]) => link.userId === userId).map(([deviceId]) => deviceId);
  }

  notifyState(deviceId: string): { notify: boolean; activeAt: number } | null {
    const link = this.links.get(deviceId);
    return link ? { notify: link.notify, activeAt: link.activeAt } : null;
  }

  online(deviceId: string, userId?: string) {
    const link = this.links.get(deviceId);
    return Boolean(link && (userId === undefined || link.userId === userId));
  }

  close(deviceId: string, code: number, frame: ServerFrame) {
    const link = this.links.get(deviceId);
    if (!link) return false;
    try {
      link.socket.send(JSON.stringify(frame));
    } catch {
    }
    try {
      link.socket.close(code, frame.type === "error" ? frame.code : undefined);
    } catch {
    }
    return true;
  }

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

  call(userId: string, deviceId: string, method: string, params: unknown, timeoutMs = PC_CALL_TIMEOUT_MS): Promise<unknown> {
    const done = (ok: boolean, detail: string | null) => {
      try {
        this.log({ userId, deviceId, method, ok, detail });
      } catch {
      }
    };
    const link = this.links.get(deviceId);
    const refuse = (error: PcError) => {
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
