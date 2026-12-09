export const PING_EVERY_MS = 25_000;
export const SILENT_MS = 70_000;
export const READY_MS = 15_000;
export const TOKEN_WAIT_MS = 20_000;
export const CALL_DEADLINE_MS = 20_000;
/** Calls that take longer by nature, each inside the API's own 120 s limit: starting an app installs and waits for it. */
const SLOW_CALLS: Record<string, number> = { "code.app.start": 110_000, "code.app.browse": 90_000 };
export const callDeadline = (method: string) => SLOW_CALLS[method] ?? CALL_DEADLINE_MS;
export const BACKOFF_FIRST_MS = 1_000;
export const BACKOFF_CAP_MS = 30_000;
export const ACTIVE_EVERY_MS = 60_000;
export const ACTIVE_IDLE_S = 180;
export const NOTIFY_TITLE_MAX = 120;
export const NOTIFY_BODY_MAX = 400;
export const SHOWN_KEEP_MS = 30 * 60_000;

export type LinkState = "off" | "connecting" | "online" | "offline";
export type PcStatus = { state: LinkState; paused: boolean; deviceId: string };
export type DeviceFile = { id: string; paused: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function linkUrl(apiUrl: string): string | null {
  try {
    const url = new URL(apiUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return `${apiUrl.replace(/\/+$/, "").replace(/^http/, "ws")}/v1/pc/link`;
  } catch {
    return null;
  }
}

export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(BACKOFF_CAP_MS, BACKOFF_FIRST_MS * 2 ** Math.max(0, Math.min(attempt, 10)));
  return Math.min(BACKOFF_CAP_MS, Math.round(base * (0.75 + random() * 0.5)));
}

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

export const inUse = (idleSeconds: number) => idleSeconds < ACTIVE_IDLE_S;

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
    case "ready":
      return {
        type: "ready",
        grants: grants(),
        paused: value.paused === true,
        ...(typeof value.deviceSecret === "string" && value.deviceSecret.length >= 16 && value.deviceSecret.length <= 200 ? { deviceSecret: value.deviceSecret } : {}),
      };
    case "grants":
      return { type: "grants", grants: grants() };
    case "call":
      return typeof value.id === "string" && typeof value.method === "string" ? { type: "call", id: value.id, method: value.method, params: value.params ?? null } : null;
    case "paused":
      return typeof value.paused === "boolean" ? { type: "paused", paused: value.paused } : null;
    case "pong":
      return { type: "pong" };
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

export const NOT_YOURS_CLOSE = 4409;
export const UNAUTHORIZED_CLOSE = 4401;

export type LinkFile = { apiUrl: string; sealed: string };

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

export function helloWithSecret(kept: { apiUrl: string; secret: string } | null, apiUrl: string | null): { apiUrl: string; deviceSecret: string } | null {
  if (!kept || (apiUrl !== null && apiUrl !== kept.apiUrl)) return null;
  return { apiUrl: kept.apiUrl, deviceSecret: kept.secret };
}

export const dropsSecret = (code: number, usedSecret: boolean) => usedSecret && code === UNAUTHORIZED_CLOSE;

export function noticeIds(frame: { id: string; data: Record<string, unknown> }): string[] {
  const covered = Array.isArray(frame.data.returnTripIds) ? frame.data.returnTripIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100) : [];
  return [frame.id, ...covered];
}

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

export const ALLOWED_WHILE_PAUSED = new Set(["info"]);

export async function answerCall(
  frame: { id: string; method: string; params: unknown },
  handlers: ReadonlyMap<string, Handler>,
  paused: boolean,
  deadlineMs = callDeadline(frame.method),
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

export function fromAppPage(frameUrl: string | undefined, appOrigins: readonly string[]): boolean {
  if (!frameUrl) return false;
  try {
    const url = new URL(frameUrl);
    return appOrigins.includes(`${url.protocol}//${url.host}`) && !/\/(summon|notch)\.html$/.test(url.pathname);
  } catch {
    return false;
  }
}
