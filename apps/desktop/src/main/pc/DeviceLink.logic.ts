/**
 * The pure half of the PC link (DeviceLink.ts): where it connects, how long it waits before trying
 * again, what the API may send, the device file, the kept device secret, notices already shown, and
 * how one call from a mate is answered. The protocol itself is described in apps/api/src/pc/pc-link.ts.
 */

export const PING_EVERY_MS = 25_000;
/** No word from the API for this long (two missed pongs and then some) means the link is dead. */
export const SILENT_MS = 70_000;
/** How long the API has to say ready after the hello. */
export const READY_MS = 15_000;
/** How long the app waits for the page to hand over a fresh sign-in token. */
export const TOKEN_WAIT_MS = 20_000;
export const CALL_DEADLINE_MS = 20_000;
export const BACKOFF_FIRST_MS = 1_000;
export const BACKOFF_CAP_MS = 30_000;
/** While the person is using this PC, the app says so this often (the API keeps the phone quiet). */
export const ACTIVE_EVERY_MS = 60_000;
/** Input within this many seconds counts as using the PC. */
export const ACTIVE_IDLE_S = 180;
/** The longest notice the API sends (it trims to these too). */
export const NOTIFY_TITLE_MAX = 120;
export const NOTIFY_BODY_MAX = 400;
/** A notice id already shown is dropped for this long (the API sends the last 15 minutes again on linking). */
export const SHOWN_KEEP_MS = 30 * 60_000;

export type LinkState = "off" | "connecting" | "online" | "offline";
export type PcStatus = { state: LinkState; paused: boolean; deviceId: string };
export type DeviceFile = { id: string; paused: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The API's WebSocket for the link, from its http(s) URL; null for anything else. */
export function linkUrl(apiUrl: string): string | null {
  try {
    const url = new URL(apiUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return `${apiUrl.replace(/\/+$/, "").replace(/^http/, "ws")}/v1/pc/link`;
  } catch {
    return null;
  }
}

/** Exponential backoff with jitter: about 1 s, 2 s, 4 s … never more than 30 s. */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(BACKOFF_CAP_MS, BACKOFF_FIRST_MS * 2 ** Math.max(0, Math.min(attempt, 10)));
  return Math.min(BACKOFF_CAP_MS, Math.round(base * (0.75 + random() * 0.5)));
}

/** The kept device file, or null when it's missing or not ours. */
export function parseDeviceFile(raw: string | null): DeviceFile | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<DeviceFile>;
    if (typeof value.id !== "string" || !UUID.test(value.id)) return null;
    return { id: value.id, paused: value.paused === true };
  } catch {
    return null;
  }
}

export type ServerFrame =
  | { type: "ready"; grants: Record<string, boolean>; paused: boolean; deviceSecret?: string }
  | { type: "grants"; grants: Record<string, boolean> }
  | { type: "call"; id: string; method: string; params: unknown }
  | { type: "paused"; paused: boolean }
  | { type: "pong" }
  | { type: "notify"; id: string; title: string; body: string; data: Record<string, unknown> }
  | { type: "error"; code: string; message: string };

export type NotifyFrame = Extract<ServerFrame, { type: "notify" }>;

/** Whether the person is using this PC: input within the last few minutes. */
export const inUse = (idleSeconds: number) => idleSeconds < ACTIVE_IDLE_S;

/** A frame from the API, or null for anything else. */
export function parseServerFrame(raw: unknown): ServerFrame | null {
  if (typeof raw !== "string") return null;
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const grants = () => (value.grants && typeof value.grants === "object" ? Object.fromEntries(Object.entries(value.grants).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean")) : {});
  switch (value.type) {
    // A new device secret comes with a ready that answered a token hello.
    case "ready":
      return {
        type: "ready",
        grants: grants(),
        paused: value.paused === true,
        ...(typeof value.deviceSecret === "string" && value.deviceSecret.length >= 16 && value.deviceSecret.length <= 200 ? { deviceSecret: value.deviceSecret } : {}),
      };
    // The user changed what mates may use on this PC (the app or the phone), while it's linked.
    case "grants":
      return { type: "grants", grants: grants() };
    case "call":
      return typeof value.id === "string" && typeof value.method === "string" ? { type: "call", id: value.id, method: value.method, params: value.params ?? null } : null;
    case "paused":
      return typeof value.paused === "boolean" ? { type: "paused", paused: value.paused } : null;
    case "pong":
      return { type: "pong" };
    // A notice for the person: what a click opens is in data, the same as the phone's push.
    case "notify":
      if (typeof value.id !== "string" || !value.id || typeof value.title !== "string" || typeof value.body !== "string") return null;
      return {
        type: "notify",
        id: value.id.slice(0, 100),
        title: value.title.slice(0, NOTIFY_TITLE_MAX),
        body: value.body.slice(0, NOTIFY_BODY_MAX),
        data: value.data && typeof value.data === "object" && !Array.isArray(value.data) ? (value.data as Record<string, unknown>) : {},
      };
    case "error":
      return { type: "error", code: String(value.code ?? "ERROR"), message: String(value.message ?? "") };
    default:
      return null;
  }
}

/** The API closed the link because this PC's id belongs to another account: make a new one. */
export const NOT_YOURS_CLOSE = 4409;
/** The API refused who the hello said it was: a token that ended, or a wrong or revoked secret. */
export const UNAUTHORIZED_CLOSE = 4401;

/** The kept link: the API it's for, and its device secret, encrypted by the system (base64). */
export type LinkFile = { apiUrl: string; sealed: string };

/** The kept link file, or null when it's missing or not ours. */
export function parseLinkFile(raw: string | null): LinkFile | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<LinkFile>;
    if (typeof value.apiUrl !== "string" || !linkUrl(value.apiUrl) || typeof value.sealed !== "string" || !value.sealed) return null;
    return { apiUrl: value.apiUrl, sealed: value.sealed };
  } catch {
    return null;
  }
}

/**
 * How the next hello says who it is: with the kept secret when there is one for this API, so no
 * page is needed; null means ask the page for a token. With no API from the page yet (started in
 * the tray), the kept one is used.
 */
export function helloWithSecret(kept: { apiUrl: string; secret: string } | null, apiUrl: string | null): { apiUrl: string; deviceSecret: string } | null {
  if (!kept || (apiUrl !== null && apiUrl !== kept.apiUrl)) return null;
  return { apiUrl: kept.apiUrl, deviceSecret: kept.secret };
}

/** A hello with the secret was refused: the secret is dropped and the page asked for a token. */
export const dropsSecret = (code: number, usedSecret: boolean) => usedSecret && code === UNAUTHORIZED_CLOSE;

/** The ids a notice stands for: its own, and the results a batch of them covers. */
export function noticeIds(frame: { id: string; data: Record<string, unknown> }): string[] {
  const covered = Array.isArray(frame.data.returnTripIds) ? frame.data.returnTripIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100) : [];
  return [frame.id, ...covered];
}

/**
 * Notices already shown, for 30 minutes, so one the API sends again (after it restarts, or a batch
 * whose results come one by one) isn't shown twice. `fresh` records the ids and says whether none
 * was seen before.
 */
export class ShownNotices {
  private readonly shown = new Map<string, number>();

  fresh(ids: readonly string[], now: number): boolean {
    for (const [id, at] of this.shown) if (now - at > SHOWN_KEEP_MS) this.shown.delete(id);
    const seen = ids.some((id) => this.shown.has(id));
    for (const id of ids) {
      this.shown.delete(id);
      this.shown.set(id, now);
    }
    while (this.shown.size > 500) this.shown.delete(this.shown.keys().next().value!);
    return !seen;
  }
}

export type CallResult = { type: "result"; id: string; ok: true; result: unknown } | { type: "result"; id: string; ok: false; error: string };
export type Handler = (params: unknown) => Promise<unknown> | unknown;

/** Methods that answer while paused: only what describes the PC, never what acts on it. */
export const ALLOWED_WHILE_PAUSED = new Set(["info"]);

/**
 * Answers one call: an unknown method or a paused PC is refused, then whatever `guard` refuses (the
 * screen methods without the platform or the user's grant); every handler races its deadline, and
 * whatever it throws comes back as a short error, never a stack.
 */
export async function answerCall(
  frame: { id: string; method: string; params: unknown },
  handlers: ReadonlyMap<string, Handler>,
  paused: boolean,
  deadlineMs = CALL_DEADLINE_MS,
  guard: (method: string) => string | null = () => null,
): Promise<CallResult> {
  const refuse = (error: string): CallResult => ({ type: "result", id: frame.id, ok: false, error });
  const handler = handlers.get(frame.method);
  if (!handler) return refuse("UNKNOWN_METHOD");
  if (paused && !ALLOWED_WHILE_PAUSED.has(frame.method)) return refuse("PC_PAUSED");
  const refusal = guard(frame.method);
  if (refusal) return refuse(refusal);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("PC_TIMEOUT")), deadlineMs);
  });
  try {
    const result = await Promise.race([Promise.resolve().then(() => handler(frame.params)), deadline]);
    return { type: "result", id: frame.id, ok: true, result: result ?? null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return refuse(message.slice(0, 200) || "PC_FAILED");
  } finally {
    clearTimeout(timer);
  }
}

/** Whether an IPC message came from the app's own main page (not the summon bar, notch or a web page). */
export function fromAppPage(frameUrl: string | undefined, appOrigins: readonly string[]): boolean {
  if (!frameUrl) return false;
  try {
    const url = new URL(frameUrl);
    return appOrigins.includes(`${url.protocol}//${url.host}`) && !/\/(summon|notch)\.html$/.test(url.pathname);
  } catch {
    return false;
  }
}
