/**
 * The pure half of This PC's screen (PcDesktop.ts): which calls need the screen, how the mate's
 * params are read, how Cua Driver's window state becomes what the API's agent sees, and how its
 * coordinates map back. No Electron and no driver here, so it's tested with node:test.
 *
 * Coordinates: Cua Driver addresses a window in "window-local screenshot pixels", the pixels of the
 * PNG its get_window_state returned. We ask it for that PNG at most MAX_LONG_EDGE on the long edge,
 * so the mate's screenshot and the driver's share one space; `shrink` covers the rare case where we
 * still have to make it smaller ourselves. Element frames come back in screen pixels, so they're
 * moved into the screenshot with the window's origin and the screenshot's scale.
 */

/** The longest edge of a screenshot the mate sees, in pixels. */
export const MAX_LONG_EDGE = 1366;
export const MAX_ELEMENTS = 150;
export const JPEG_QUALITY = 80;
/** The most windows `windows.list` describes, frontmost first. */
export const MAX_WINDOWS = 20;
export const MAX_APPS = 60;

/** Device methods that look at or act on the screen: they need the driver and the user's screen grant. */
export const SCREEN_METHODS = new Set([
  "pc.session.start", "pc.session.end", "state", "click", "type", "press", "hotkey", "scroll", "drag", "move",
  "apps.list", "windows.list", "app.open", "window.focus",
]);

/** Whether This PC can drive the screen at all: Windows for now (macOS next, with its permissions). */
export const screenPlatform = (platform: NodeJS.Platform) => platform === "win32";

/**
 * Why a screen call can't run, or null when it can. The PC link's own refusals (an unknown method,
 * paused) come first in answerCall; this adds the platform and the user's screen grant.
 */
export function refuseScreen(method: string, options: { supported: boolean; granted: boolean }): string | null {
  if (!SCREEN_METHODS.has(method)) return null;
  if (!options.supported) return "PC_UNSUPPORTED";
  if (!options.granted) return "SCREEN_NOT_ALLOWED";
  return null;
}

/** The session the driver keeps for one goal, named after the mate so its cursor badge says who's working. */
export function sessionName(mateName: unknown): string {
  const name = typeof mateName === "string" ? mateName.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 40) : "";
  return `${name || "Your mate"} · Mates`;
}

// ── Params ────────────────────────────────────────────────────────────────────────────────

export class ParamError extends Error {
  constructor(message: string) {
    super(`BAD_PARAMS: ${message}`);
  }
}

type Params = Record<string, unknown>;
const object = (value: unknown): Params => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ParamError("expected an object");
  return value as Params;
};
const text = (params: Params, key: string, max = 200): string => {
  const value = params[key];
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new ParamError(`${key} must be a short string`);
  return value;
};
const optionalText = (params: Params, key: string, max = 200): string | undefined => (params[key] === undefined || params[key] === null ? undefined : text(params, key, max));
const number = (params: Params, key: string): number => {
  const value = params[key];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new ParamError(`${key} must be a number`);
  return value;
};
const goal = (params: Params) => text(params, "goalId", 100);
/** Window ids are HWNDs: whole numbers carried as strings, since they may not fit a double. */
const windowId = (value: unknown): string => {
  const id = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof id !== "string" || !/^\d{1,20}$/.test(id)) throw new ParamError("window must be a window id");
  return id;
};

export type SessionStartParams = { goalId: string; mateName: string; color?: string };
export function readSessionStart(raw: unknown): SessionStartParams {
  const params = object(raw);
  const color = optionalText(params, "color", 20);
  return { goalId: goal(params), mateName: sessionName(params.mateName), ...(color && /^#[0-9a-f]{6}$/i.test(color) ? { color } : {}) };
}

export const readGoal = (raw: unknown) => ({ goalId: goal(object(raw)) });

export function readState(raw: unknown): { goalId: string; window?: string } {
  const params = object(raw);
  return { goalId: goal(params), ...(params.window === undefined || params.window === null ? {} : { window: windowId(params.window) }) };
}

export type ClickParams = { goalId: string; element?: string; x?: number; y?: number; button: "left" | "right" | "middle"; double: boolean };
export function readClick(raw: unknown): ClickParams {
  const params = object(raw);
  const button = params.button === "right" || params.button === "middle" ? params.button : "left";
  const base = { goalId: goal(params), button, double: params.double === true } as const;
  if (typeof params.element === "string" && params.element) return { ...base, element: text(params, "element", 100) };
  return { ...base, x: number(params, "x"), y: number(params, "y") };
}

/** Typed text is never logged or echoed; a cap keeps one call within its deadline. */
export function readType(raw: unknown): { goalId: string; text: string } {
  const params = object(raw);
  const value = params.text;
  if (typeof value !== "string" || value.length > 4_000) throw new ParamError("text must be a string under 4000 characters");
  return { goalId: goal(params), text: value };
}

const KEY_NAMES: Record<string, string> = {
  enter: "return", return: "return", esc: "escape", escape: "escape", tab: "tab", space: "space", backspace: "backspace",
  delete: "delete", del: "delete", up: "up", down: "down", left: "left", right: "right", arrowup: "up", arrowdown: "down",
  arrowleft: "left", arrowright: "right", home: "home", end: "end", pageup: "pageup", pagedown: "pagedown", pgup: "pageup",
  pgdn: "pagedown", page_up: "pageup", page_down: "pagedown",
};
const MODIFIERS: Record<string, string> = { ctrl: "ctrl", control: "ctrl", shift: "shift", alt: "alt", option: "alt", win: "win", meta: "win", super: "win", cmd: "win", command: "win" };

/** A key as Cua Driver names it on Windows (return, escape, pagedown, f5, a…), or null for one it doesn't know. */
export function keyName(key: string): string | null {
  const lower = key.trim().toLowerCase();
  if (KEY_NAMES[lower]) return KEY_NAMES[lower]!;
  if (/^f([1-9]|1[0-2])$/.test(lower)) return lower;
  if (/^[a-z0-9]$/.test(lower)) return lower;
  if (lower.length === 1 && /[-=[\];',./`\\]/.test(lower)) return lower;
  return null;
}
export const modifierName = (key: string) => MODIFIERS[key.trim().toLowerCase()] ?? null;

export function readPress(raw: unknown): { goalId: string; key: string; modifiers: string[] } {
  const params = object(raw);
  const key = keyName(text(params, "key", 30));
  if (!key) throw new ParamError("unknown key");
  const modifiers = Array.isArray(params.modifiers) ? params.modifiers.map((m) => (typeof m === "string" ? modifierName(m) : null)) : [];
  if (modifiers.some((m) => m === null)) throw new ParamError("unknown modifier");
  return { goalId: goal(params), key, modifiers: [...new Set(modifiers as string[])] };
}

/** "ctrl+shift+t" or ["ctrl", "shift", "t"]: modifiers first, then exactly one key. */
export function readHotkey(raw: unknown): { goalId: string; keys: string[] } {
  const params = object(raw);
  const parts = Array.isArray(params.keys) ? params.keys : typeof params.keys === "string" ? params.keys.split("+") : null;
  if (!parts || parts.length < 2 || parts.length > 5 || parts.some((part) => typeof part !== "string")) throw new ParamError("keys must be like ctrl+c");
  const names = parts as string[];
  const modifiers = names.slice(0, -1).map(modifierName);
  const key = keyName(names.at(-1)!) ?? modifierName(names.at(-1)!);
  if (modifiers.some((m) => m === null) || !key) throw new ParamError("keys must be modifiers then one key");
  return { goalId: goal(params), keys: [...(modifiers as string[]), key] };
}

export function readScroll(raw: unknown): { goalId: string; x: number; y: number; direction: "up" | "down" | "left" | "right"; amount: number } {
  const params = object(raw);
  const direction = params.direction === "up" || params.direction === "left" || params.direction === "right" ? params.direction : "down";
  const amount = Math.min(10, Math.max(1, Math.round(typeof params.amount === "number" ? params.amount : 3)));
  return { goalId: goal(params), x: number(params, "x"), y: number(params, "y"), direction, amount };
}

export function readDrag(raw: unknown): { goalId: string; fx: number; fy: number; tx: number; ty: number } {
  const params = object(raw);
  return { goalId: goal(params), fx: number(params, "fx"), fy: number(params, "fy"), tx: number(params, "tx"), ty: number(params, "ty") };
}

export function readMove(raw: unknown): { goalId: string; x: number; y: number } {
  const params = object(raw);
  return { goalId: goal(params), x: number(params, "x"), y: number(params, "y") };
}

export function readOpenApp(raw: unknown): { goalId: string; name: string } {
  const params = object(raw);
  return { goalId: goal(params), name: text(params, "name", 120).trim() };
}

export function readFocusWindow(raw: unknown): { goalId: string; window: string } {
  const params = object(raw);
  return { goalId: goal(params), window: windowId(params.id ?? params.window) };
}

// ── Windows ───────────────────────────────────────────────────────────────────────────────

/** A window as list_windows reports it, with the id as a string. */
export type PcWindow = { id: string; pid: number; app: string; title: string; bounds: { x: number; y: number; width: number; height: number }; onScreen: boolean; minimized: boolean; z: number | null; kind?: string };

/**
 * The window a mate works in when it hasn't picked one: the frontmost ordinary window that's on
 * screen and isn't ours (the app's own windows are never the mate's to drive or see).
 */
export function pickWindow(windows: readonly PcWindow[], ownPids: ReadonlySet<number>): PcWindow | null {
  const usable = windows.filter((w) => usable_(w, ownPids));
  if (!usable.length) return null;
  // Higher z is closer to the front; with no order known, the driver's own order is kept.
  return [...usable].sort((a, b) => (b.z ?? -Infinity) - (a.z ?? -Infinity))[0]!;
}

const usable_ = (w: PcWindow, ownPids: ReadonlySet<number>) => !ownPids.has(w.pid) && !w.kind && w.onScreen && !w.minimized && w.bounds.width > 40 && w.bounds.height > 40;

/** Windows the mate may switch to, frontmost first, without ours. */
export function listedWindows(windows: readonly PcWindow[], ownPids: ReadonlySet<number>) {
  return windows
    .filter((w) => !ownPids.has(w.pid) && !w.kind && w.bounds.width > 40 && w.bounds.height > 40 && (w.title || w.app))
    .sort((a, b) => (b.z ?? -Infinity) - (a.z ?? -Infinity))
    .slice(0, MAX_WINDOWS)
    .map((w) => ({ id: w.id, title: w.title.slice(0, 80), app: w.app.slice(0, 40), minimized: w.minimized }));
}

// ── Screenshot and elements ───────────────────────────────────────────────────────────────

export type Box = { x: number; y: number; width: number; height: number };

/**
 * How the window's screen pixels map into the mate's screenshot. `shot` is the driver's PNG size,
 * `bounds` the window on screen; `shrink` (≤ 1) is any further scaling we apply to the PNG.
 */
export function geometry(bounds: Box, shot: { width: number; height: number }) {
  const long = Math.max(shot.width, shot.height);
  const shrink = long > MAX_LONG_EDGE ? MAX_LONG_EDGE / long : 1;
  const width = Math.max(1, Math.round(shot.width * shrink));
  const height = Math.max(1, Math.round(shot.height * shrink));
  const scale = bounds.width > 0 ? width / bounds.width : shrink;
  return { width, height, shrink, scale, origin: { x: bounds.x, y: bounds.y } };
}

/** A point in the mate's screenshot as the driver's window-local screenshot pixel. */
export const toDriverPoint = (x: number, y: number, shrink: number) => ({ x: Math.round(x / shrink), y: Math.round(y / shrink) });

/** Windows UI Automation control types, as the driver names them, in the words the agent already knows (apps/api desktop/types.ts INTERACTIVE_ROLES). */
const ROLES: Record<string, string> = {
  button: "push button", splitbutton: "split button", hyperlink: "link", link: "link", edit: "entry", document: "document",
  checkbox: "check box", radiobutton: "radio button", combobox: "combo box", menuitem: "menu item", tabitem: "page tab",
  listitem: "list item", treeitem: "tree item", dataitem: "table cell", slider: "slider", spinner: "spin button", menu: "menu",
};

/** Our role for a UIA control type, or null for layout and chrome (panes, title bars, scroll bars, text). */
export function mapRole(role: string | undefined, isPassword: boolean | undefined): string | null {
  const key = (role ?? "").replace(/^ControlType\./i, "").replace(/[\s_-]/g, "").toLowerCase();
  const mapped = ROLES[key] ?? null;
  if (mapped === "entry" && isPassword) return "password text";
  return mapped;
}

/** One element as get_window_state returns it (tree_format "elements"), as far as we read it. */
export type DriverElement = { elementToken?: string; role: string; label?: string; enabled?: boolean; isPassword?: boolean; actions?: string[]; frame?: { x: number; y: number; w: number; h: number } };

/** What the API's agent sees: never a field's value, and password fields marked secret. */
export type PcElement = { id: string; role: string; name: string; bounds: Box; focused: boolean; secret: boolean };

/** The window's controls in screenshot coordinates: interactive, on the screenshot, at most `limit`. */
export function toElements(raw: readonly DriverElement[], map: { origin: { x: number; y: number }; scale: number; width: number; height: number }, limit = MAX_ELEMENTS): PcElement[] {
  const out: PcElement[] = [];
  for (const element of raw) {
    if (out.length >= limit) break;
    const role = mapRole(element.role, element.isPassword);
    if (!role || !element.elementToken || !element.frame || element.enabled === false) continue;
    const x = Math.round((element.frame.x - map.origin.x) * map.scale);
    const y = Math.round((element.frame.y - map.origin.y) * map.scale);
    const width = Math.round(element.frame.w * map.scale);
    const height = Math.round(element.frame.h * map.scale);
    if (width <= 0 || height <= 0 || x + width <= 0 || y + height <= 0 || x >= map.width || y >= map.height) continue;
    const secret = element.isPassword === true;
    out.push({
      id: element.elementToken,
      role,
      // A password field's label can be an automation id; it's still only a name, never the value.
      name: (element.label ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
      bounds: { x: Math.max(0, x), y: Math.max(0, y), width: Math.min(width, map.width - Math.max(0, x)), height: Math.min(height, map.height - Math.max(0, y)) },
      // Windows' UIA walk doesn't say which control has focus; the API gates typing on the last target instead.
      focused: false,
      secret,
    });
  }
  return out;
}

// ── Driver refusals ───────────────────────────────────────────────────────────────────────

/**
 * Whether the driver refused because background delivery can't reach this target. It says so with
 * the `background_unavailable` code, as a thrown DriverError.Tool (click) or an error ToolResult
 * (the other actions). Only then is the same action sent again in the foreground.
 */
export function backgroundUnavailable(outcome: unknown): boolean {
  if (!outcome || typeof outcome !== "object") return false;
  const value = outcome as { errorCode?: unknown; isError?: unknown; inner?: { errorCode?: unknown }; action?: { error?: { code?: unknown } }; error?: { code?: unknown } };
  const codes = [value.inner?.errorCode, value.isError ? value.errorCode : undefined, value.action?.error?.code, value.error?.code];
  return codes.some((code) => code === "background_unavailable");
}

/** A short, value-free error from a driver failure, safe to send back over the link. */
export function driverMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const inner = (error as { inner?: { errorCode?: unknown; reason?: unknown; message?: unknown } }).inner;
    const code = typeof inner?.errorCode === "string" && inner.errorCode ? inner.errorCode : null;
    if (code) return `DRIVER_${code.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`.slice(0, 60);
  }
  if (error instanceof ParamError) return error.message.slice(0, 200);
  return "PC_DRIVER_FAILED";
}

/** A point in the mate's screenshot as a physical screen pixel, for the mate's cursor (main/pc/MateCursor.ts). */
export const toScreenPoint = (x: number, y: number, map: { origin: { x: number; y: number }; scale: number }) => ({
  x: Math.round(map.origin.x + x / (map.scale || 1)),
  y: Math.round(map.origin.y + y / (map.scale || 1)),
});

/** The middle of a box. */
export const centre = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
