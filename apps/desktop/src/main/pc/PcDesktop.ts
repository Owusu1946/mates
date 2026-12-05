import * as Electron from "electron";
import * as NodeFS from "node:fs";
import { createRequire } from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
// Types only: the driver itself (a native library) loads on the first screen call, never at start.
import type * as Cua from "@trycua/cua-driver";
import type { Handler } from "./DeviceLink.logic.ts";
import {
  backgroundUnavailable,
  driverMessage,
  geometry,
  JPEG_QUALITY,
  listedWindows,
  MAX_APPS,
  MAX_ELEMENTS,
  MAX_LONG_EDGE,
  pickWindow,
  readClick,
  readDrag,
  readFocusWindow,
  readGoal,
  readHotkey,
  readMove,
  readOpenApp,
  readPress,
  readScroll,
  readSessionStart,
  readState,
  readType,
  screenPlatform,
  sessionName,
  toDriverPoint,
  toElements,
  type DriverElement,
  type PcWindow,
  centre,
  toScreenPoint,
} from "./PcDesktop.logic.ts";
import { createMateCursor } from "./MateCursor.ts";

/**
 * This PC's screen, for mates (PR 2 of docs/desktop "This PC"): the device methods the API's
 * computer agent calls over the PC link (apps/api/src/desktop/pc.ts), done with Cua Driver
 * (@trycua/cua-driver, MIT) in this process.
 *
 * - One driver, created on the first screen call (nothing native loads while the app starts:
 *   docs/desktop/stack.md) and shut down when the app quits. It's the SDK's same-process runtime
 *   (`CuaDriver.create`), which on Windows needs no daemon or executable of its own.
 * - One driver session per goal, named after the mate ("Kofi · Mates"): the agent cursor shows
 *   that name, and the session's window is the one the mate looks at and acts in.
 * - Background delivery first. Only when the driver refuses with `background_unavailable` is the
 *   same action sent again in the foreground, where the driver raises the window, acts, and gives
 *   the user's previous window back.
 * - No shell and no files: there's no `exec` here. Typed text is never logged.
 * - The app's own windows are never the mate's: they're left out of the windows it can pick, and
 *   every overlay of ours already keeps out of captures (setContentProtection).
 */

type Driver = Cua.CuaDriverLike;
type Sdk = typeof Cua;
type Target = { pid: number; windowId: bigint; id: string };
type Session = {
  name: string;
  target: Target | null;
  /** The last screenshot's scaling, to map the mate's x/y back to the driver's pixels. */
  shrink: number;
  usedAt: number;
  /** The last screenshot's place on screen and its controls, so the mate's cursor can glide to them. */
  map?: { origin: { x: number; y: number }; scale: number };
  boxes?: Map<string, { x: number; y: number; width: number; height: number }>;
};

/** Sessions nobody has used for this long are dropped (a goal whose worker died never ends its own). */
const SESSION_IDLE_MS = 30 * 60_000;
/** How long after a paste the user's clipboard is put back. */
const PASTE_SETTLE_MS = 250;

/** Where the SDK's entry file is: unpacked from the asar when packaged, so its native library loads from a real path. */
function sdkEntry(): string | null {
  try {
    if (Electron.app.isPackaged) {
      const file = NodePath.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "@trycua", "cua-driver", "dist", "index.js");
      return NodeFS.existsSync(file) ? file : null;
    }
    // The SDK is ESM-only (an `import` export and no `require` one), so it's resolved as an import.
    return NodeURL.fileURLToPath(import.meta.resolve("@trycua/cua-driver"));
  } catch {
    return null;
  }
}

/**
 * Whether the driver's native package for this PC is installed, without loading it: the platform
 * package (@trycua/cua-driver-win32-x64-msvc…) sits next to the SDK, as an optional dependency.
 */
export function screenSupported(): boolean {
  if (!screenPlatform(process.platform) || (process.arch !== "x64" && process.arch !== "arm64")) return false;
  const entry = sdkEntry();
  if (!entry) return false;
  try {
    createRequire(entry).resolve(`@trycua/cua-driver-win32-${process.arch}-msvc/package.json`);
    return true;
  } catch {
    return false;
  }
}

const toWindow = (w: Cua.WindowInfo): PcWindow => ({
  id: w.windowId.toString(),
  pid: w.pid ?? 0,
  app: w.appName,
  title: w.title,
  bounds: w.bounds,
  onScreen: w.isOnScreen,
  minimized: w.minimized === true,
  z: w.zIndex === undefined ? null : Number(w.zIndex),
  ...(w.kind ? { kind: w.kind } : {}),
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createPcDesktop() {
  let loading: Promise<{ sdk: Sdk; driver: Driver }> | null = null;
  let closed = false;
  const sessions = new Map<string, Session>();
  const cursor = createMateCursor();

  const load = () => {
    if (closed) return Promise.reject(new Error("PC_UNAVAILABLE"));
    loading ??= (async () => {
      const entry = sdkEntry();
      if (!entry || !screenSupported()) throw new Error("PC_UNSUPPORTED");
      const sdk = (await import(/* @vite-ignore */ NodeURL.pathToFileURL(entry).href)) as Sdk;
      // `embedded` keeps it in this process everywhere (on macOS create() would look for CuaDriver.app).
      const driver = sdk.CuaDriver.create({ embedded: true, claudeCodeCompatibility: false });
      return { sdk, driver };
    })().catch((error: unknown) => {
      loading = null;
      console.warn("pc_driver_failed", { message: error instanceof Error ? error.message.slice(0, 200) : String(error) });
      throw new Error(error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : "PC_DRIVER_UNAVAILABLE");
    });
    return loading;
  };

  /** The app's own processes: their windows are never the mate's to see or drive. */
  const ownPids = () => new Set([process.pid, ...Electron.app.getAppMetrics().map((metric) => metric.pid)]);

  const prune = () => {
    const now = Date.now();
    for (const [goalId, session] of sessions) if (now - session.usedAt > SESSION_IDLE_MS) sessions.delete(goalId);
  };

  /** The goal's session; one that wasn't started (an older API) gets a plain name. */
  const sessionFor = (goalId: string): Session => {
    prune();
    let session = sessions.get(goalId);
    if (!session) {
      session = { name: sessionName(null), target: null, shrink: 1, usedAt: Date.now() };
      sessions.set(goalId, session);
    }
    session.usedAt = Date.now();
    return session;
  };

  const windows = async (driver: Driver, sdk: Sdk, pid?: number) =>
    (await driver.listWindows(sdk.ListWindowsInput.new(pid === undefined ? {} : { pid }))).windows.map(toWindow);

  const asTarget = (w: PcWindow): Target => ({ pid: w.pid, windowId: BigInt(w.id), id: w.id });

  /** The session's window, picking the frontmost one of the user's when it has none (or it closed). */
  const targetOf = async (session: Session, driver: Driver, sdk: Sdk, all?: PcWindow[]): Promise<Target> => {
    // Acting: the window the last look was at, with no extra call (the driver refuses one that's gone).
    if (!all && session.target) return session.target;
    const list = all ?? (await windows(driver, sdk));
    const own = ownPids();
    if (session.target) {
      const still = list.find((w) => w.id === session.target!.id && !own.has(w.pid));
      if (still) return session.target;
    }
    const picked = pickWindow(list, own);
    if (!picked) throw new Error("NO_WINDOW");
    session.target = asTarget(picked);
    return session.target;
  };

  const windowTarget = (sdk: Sdk, target: Target) => new sdk.ActionTarget.Window({ pid: target.pid, windowId: target.windowId });

  /** Runs a ToolResult action in the background, and again in the foreground only when the driver says background can't reach it. */
  const withFallback = async (background: () => Promise<Cua.ToolResult>, foreground: () => Promise<Cua.ToolResult | void>) => {
    const failed = (result: Cua.ToolResult) => new Error(result.errorCode ? driverMessage({ inner: { errorCode: result.errorCode } }) : "PC_ACTION_FAILED");
    // A refusal can come back as an error result or be thrown (DriverError.Tool); both carry the code.
    const first = await background().catch((error: unknown) => {
      if (backgroundUnavailable(error)) return null;
      throw new Error(driverMessage(error));
    });
    if (first && !backgroundUnavailable(first)) {
      if (first.isError) throw failed(first);
      return { ok: true as const, route: "background" as const };
    }
    const second = await foreground().catch((error: unknown) => {
      throw new Error(driverMessage(error));
    });
    if (second && second.isError) throw failed(second);
    return { ok: true as const, route: "foreground" as const };
  };

  /** Glides the mate's cursor to a point in its last screenshot (nothing to do before the first look). */
  const glideTo = async (session: Session, point: { x: number; y: number } | null) => {
    if (!point || !session.map) return;
    await cursor.moveTo(toScreenPoint(point.x, point.y, session.map)).catch(() => undefined);
  };

  /** The generic tool call, for the explicit foreground retry the typed inputs don't carry. */
  const tool = (driver: Driver, name: string, args: Record<string, unknown>) => driver.callTool(name, JSON.stringify(args));
  const windowArgs = (session: Session, target: Target) => ({ pid: target.pid, window_id: Number(target.windowId), session: session.name });

  // ── Methods ───────────────────────────────────────────────────────────────────────────

  const startSession: Handler = async (raw) => {
    const params = readSessionStart(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    session.name = params.mateName;
    cursor.show(params.mateName.replace(/ · Mates$/, ""), params.color);
    // The mate's name rides on the cursor's badge. Cua's cursor colour comes from installed themes
    // only (no per-session colour yet), so the default theme it is; reduced motion follows Windows.
    await driver.startSession(sdk.StartSessionInput.new({
      session: session.name,
      cursorTheme: { themeId: "cua.default", reducedMotion: sdk.CursorReducedMotion.Auto },
      cursorBadge: { showSessionLabel: true },
    }));
    return { ok: true, session: session.name };
  };

  const endSession: Handler = async (raw) => {
    const { goalId } = readGoal(raw);
    const session = sessions.get(goalId);
    sessions.delete(goalId);
    cursor.hide();
    if (!session || !loading) return { ok: true };
    const { sdk, driver } = await load();
    await driver.endSession(sdk.EndSessionInput.new({ session: session.name })).catch(() => undefined);
    return { ok: true };
  };

  /** The window's tree and screenshot in one driver call, plus the user's windows to switch to. */
  const state: Handler = async (raw) => {
    const params = readState(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const all = await windows(driver, sdk);
    const own = ownPids();
    if (params.window) {
      const chosen = all.find((w) => w.id === params.window && !own.has(w.pid));
      if (!chosen) throw new Error("NO_WINDOW");
      session.target = asTarget(chosen);
    }
    const target = await targetOf(session, driver, sdk, all).catch(() => null);
    // Nothing open (or everything minimised): a blank look, so the mate can still open an app.
    if (!target) {
      const blank = Electron.nativeImage.createFromBitmap(Buffer.alloc(640 * 360 * 4, 255), { width: 640, height: 360 });
      return { jpegBase64: blank.toJPEG(JPEG_QUALITY).toString("base64"), width: 640, height: 360, scale: 1, origin: { x: 0, y: 0 }, window: null, elements: [], windows: listedWindows(all, own) };
    }
    const read = await driver.getWindowState(sdk.GetWindowStateInput.new({
      pid: target.pid,
      windowId: target.windowId,
      session: session.name,
      treeFormat: "elements",
      maxImageDimension: MAX_LONG_EDGE,
      maxElements: 400,
    }));
    const image = read.images[0];
    if (!image) throw new Error("NO_SCREENSHOT");
    let picture = Electron.nativeImage.createFromBuffer(Buffer.from(image.dataBase64, "base64"));
    const size = picture.getSize();
    const shot = { width: read.screenshotWidth ?? size.width, height: read.screenshotHeight ?? size.height };
    const listed = all.find((w) => w.id === target.id);
    const bounds = read.windowBounds ?? listed?.bounds ?? { x: 0, y: 0, width: shot.width, height: shot.height };
    const map = geometry(bounds, shot);
    if (map.shrink < 1) picture = picture.resize({ width: map.width, height: map.height, quality: "good" });
    session.shrink = map.shrink;
    const elements = toElements((read.elements ?? []) as DriverElement[], map, MAX_ELEMENTS);
    session.map = { origin: map.origin, scale: map.scale };
    session.boxes = new Map(elements.map((element) => [element.id, element.bounds]));
    return {
      jpegBase64: picture.toJPEG(JPEG_QUALITY).toString("base64"),
      width: map.width,
      height: map.height,
      scale: map.scale,
      origin: map.origin,
      window: { id: target.id, title: (read.windowTitle ?? listed?.title ?? "").slice(0, 120), app: (read.appName ?? listed?.app ?? "").slice(0, 60) },
      elements,
      windows: listedWindows(all, own),
    };
  };

  const click: Handler = async (raw) => {
    const params = readClick(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const target = await targetOf(session, driver, sdk);
    const position = params.element
      ? new sdk.ClickPosition.Element({ elementToken: params.element })
      : new sdk.ClickPosition.Coordinates(toDriverPoint(params.x!, params.y!, session.shrink));
    const box = params.element ? session.boxes?.get(params.element) : undefined;
    await glideTo(session, box ? centre(box) : params.x !== undefined ? { x: params.x, y: params.y! } : null);
    cursor.pulse();
    const button = params.button === "right" ? sdk.ClickButton.Right : params.button === "middle" ? sdk.ClickButton.Middle : sdk.ClickButton.Left;
    const send = (deliveryMode: Cua.InputDeliveryMode) =>
      driver.click(sdk.ClickInput.new({ target: windowTarget(sdk, target), position, deliveryMode, session: session.name, button, count: params.double ? 2 : 1 }));
    let result: Cua.ActionResult;
    let route: "background" | "foreground" = "background";
    try {
      result = await send(sdk.InputDeliveryMode.Background);
    } catch (error) {
      if (!backgroundUnavailable(error)) throw new Error(driverMessage(error));
      route = "foreground";
      result = await send(sdk.InputDeliveryMode.Foreground).catch((again: unknown) => {
        throw new Error(driverMessage(again));
      });
    }
    if (route === "background" && result.effect === sdk.ActionEffect.Refused && backgroundUnavailable(result)) {
      route = "foreground";
      result = await send(sdk.InputDeliveryMode.Foreground).catch((again: unknown) => {
        throw new Error(driverMessage(again));
      });
    }
    if (result.effect === sdk.ActionEffect.Refused) throw new Error(result.error?.code ? `DRIVER_${result.error.code.toUpperCase()}` : "PC_CLICK_REFUSED");
    return { ok: true, route };
  };

  /**
   * Text into the focused field. When the driver can't type there in the background, it's pasted:
   * the user's clipboard is kept, the text goes on it for the paste, and theirs is put back.
   */
  const type: Handler = async (raw) => {
    const params = readType(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const target = await targetOf(session, driver, sdk);
    let pasted = null as "background" | "foreground" | null;
    const result = await withFallback(
      () => driver.typeText(sdk.TypeTextInput.new({ text: params.text, target: windowTarget(sdk, target), session: session.name })),
      async () => {
        const saved = await saveClipboard();
        try {
          await Electron.clipboard.writeText(params.text);
          // Paste is itself background first; Ctrl+V goes in the foreground only if the driver says it must.
          ({ route: pasted } = await withFallback(
            () => driver.hotkey(sdk.HotkeyInput.new({ keys: ["ctrl", "v"], target: windowTarget(sdk, target), session: session.name })),
            () => tool(driver, "hotkey", { keys: ["ctrl", "v"], ...windowArgs(session, target), delivery_mode: "foreground" }),
          ));
          await sleep(PASTE_SETTLE_MS);
        } finally {
          await restoreClipboard(saved);
        }
      },
    );
    return pasted ? { ok: true, route: pasted, pasted: true } : result;
  };

  const press: Handler = async (raw) => {
    const params = readPress(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const target = await targetOf(session, driver, sdk);
    return withFallback(
      () => driver.pressKey(sdk.PressKeyInput.new({ key: params.key, modifiers: params.modifiers, target: windowTarget(sdk, target), session: session.name })),
      () => tool(driver, "press_key", { key: params.key, modifiers: params.modifiers, ...windowArgs(session, target), delivery_mode: "foreground" }),
    );
  };

  const hotkey: Handler = async (raw) => {
    const params = readHotkey(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const target = await targetOf(session, driver, sdk);
    return withFallback(
      () => driver.hotkey(sdk.HotkeyInput.new({ keys: params.keys, target: windowTarget(sdk, target), session: session.name })),
      () => tool(driver, "hotkey", { keys: params.keys, ...windowArgs(session, target), delivery_mode: "foreground" }),
    );
  };

  const scroll: Handler = async (raw) => {
    const params = readScroll(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const target = await targetOf(session, driver, sdk);
    await glideTo(session, { x: params.x, y: params.y });
    const point = toDriverPoint(params.x, params.y, session.shrink);
    const direction = { up: sdk.ScrollDirection.Up, down: sdk.ScrollDirection.Down, left: sdk.ScrollDirection.Left, right: sdk.ScrollDirection.Right }[params.direction];
    const send = (deliveryMode: Cua.InputDeliveryMode) =>
      driver.scroll(sdk.ScrollInput.new({ ...point, direction, amount: BigInt(params.amount), target: windowTarget(sdk, target), session: session.name, deliveryMode }));
    return withFallback(() => send(sdk.InputDeliveryMode.Background), () => send(sdk.InputDeliveryMode.Foreground));
  };

  const drag: Handler = async (raw) => {
    const params = readDrag(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const target = await targetOf(session, driver, sdk);
    const from = toDriverPoint(params.fx, params.fy, session.shrink);
    const to = toDriverPoint(params.tx, params.ty, session.shrink);
    await glideTo(session, { x: params.fx, y: params.fy });
    cursor.pulse();
    void glideTo(session, { x: params.tx, y: params.ty });
    return withFallback(
      () => driver.drag(sdk.DragInput.new({ fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, target: windowTarget(sdk, target), session: session.name })),
      () => tool(driver, "drag", { from_x: from.x, from_y: from.y, to_x: to.x, to_y: to.y, ...windowArgs(session, target), delivery_mode: "foreground" }),
    );
  };

  /** Moves only the mate's own cursor overlay, never the user's pointer. */
  const move: Handler = async (raw) => {
    const params = readMove(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const target = await targetOf(session, driver, sdk);
    await glideTo(session, { x: params.x, y: params.y });
    const point = toDriverPoint(params.x, params.y, session.shrink);
    await driver.moveCursor(sdk.MoveCursorInput.new({ ...point, target: windowTarget(sdk, target), session: session.name }));
    return { ok: true };
  };

  const appsList: Handler = async () => {
    const { sdk, driver } = await load();
    const { apps } = await driver.listApps(sdk.ListAppsInput.new({}));
    return {
      apps: [...apps]
        .sort((a, b) => Number(b.running) - Number(a.running))
        .slice(0, MAX_APPS)
        .map((app) => ({ name: app.name.slice(0, 60), running: app.running })),
    };
  };

  const windowsList: Handler = async () => {
    const { sdk, driver } = await load();
    return { windows: listedWindows(await windows(driver, sdk), ownPids()) };
  };

  /** Opens an app without bringing it in front of the user (launch_app), and makes its window the mate's. */
  const openApp: Handler = async (raw) => {
    const params = readOpenApp(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const launched = await tool(driver, "launch_app", { name: params.name, session: session.name });
    if (launched.isError) throw new Error(launched.errorCode ? `DRIVER_${launched.errorCode.toUpperCase()}` : "APP_NOT_FOUND");
    let pid: number | undefined;
    try {
      const value = JSON.parse(launched.structuredJson ?? "{}") as { pid?: unknown };
      if (typeof value.pid === "number") pid = value.pid;
    } catch {
      // No structured answer: look for its window below by what's newly open.
    }
    // Its window can take a moment to appear (launch_app's own note): look a few times.
    for (let tries = 0; pid !== undefined && tries < 6; tries++) {
      const picked = pickWindow(await windows(driver, sdk, pid), ownPids());
      if (picked) {
        session.target = asTarget(picked);
        return { ok: true, window: { id: picked.id, title: picked.title.slice(0, 80), app: picked.app.slice(0, 40) } };
      }
      await sleep(500);
    }
    return { ok: true, window: null };
  };

  /** Makes a window the mate's: it looks and acts there from now on. Nothing is raised. */
  const focusWindow: Handler = async (raw) => {
    const params = readFocusWindow(raw);
    const { sdk, driver } = await load();
    const session = sessionFor(params.goalId);
    const chosen = (await windows(driver, sdk)).find((w) => w.id === params.window && !ownPids().has(w.pid));
    if (!chosen) throw new Error("NO_WINDOW");
    session.target = asTarget(chosen);
    return { ok: true, window: { id: chosen.id, title: chosen.title.slice(0, 80), app: chosen.app.slice(0, 40) } };
  };

  /** Errors from the driver come back as short codes, never with what was typed or seen. */
  const guarded = (handler: Handler): Handler => async (params) => {
    try {
      return await handler(params);
    } catch (error) {
      if (error instanceof Error && /^[A-Z][A-Z0-9_]*(:|$)/.test(error.message)) throw error;
      throw new Error(driverMessage(error));
    }
  };

  const handlers = new Map<string, Handler>(
    Object.entries({
      "pc.session.start": startSession,
      "pc.session.end": endSession,
      state,
      click,
      type,
      press,
      hotkey,
      scroll,
      drag,
      move,
      "apps.list": appsList,
      "windows.list": windowsList,
      "app.open": openApp,
      "window.focus": focusWindow,
    }).map(([method, handler]) => [method, guarded(handler)]),
  );

  /** Ends every session and stops the driver; called once as the app quits. */
  const shutdown = async () => {
    if (closed) return;
    closed = true;
    const running = loading;
    if (!running) return;
    try {
      const { sdk, driver } = await running;
      await Promise.all([...sessions.values()].map((session) => driver.endSession(sdk.EndSessionInput.new({ session: session.name })).catch(() => undefined)));
      sessions.clear();
      await driver.shutdown();
      const destroyable = driver as Driver & { uniffiDestroy?: () => void };
      destroyable.uniffiDestroy?.();
    } catch {
      // It never loaded, or it's already gone.
    }
  };

  return { handlers, shutdown };
}

/** Everything on the user's clipboard, every format, so it can be put back exactly after a paste. */
async function saveClipboard(): Promise<Electron.ClipboardItem[]> {
  try {
    const items = await Electron.clipboard.read();
    return await Promise.all(items.map(async (item) => new Electron.ClipboardItem(Object.fromEntries(await Promise.all(item.types.map(async (type) => [type, await item.getType(type)] as const))))));
  } catch {
    return [];
  }
}

async function restoreClipboard(saved: Electron.ClipboardItem[]) {
  try {
    if (saved.length) await Electron.clipboard.write(saved);
    else Electron.clipboard.clear();
  } catch {
    // Best effort: the clipboard is the user's, and an empty one is better than our text left on it.
    Electron.clipboard.clear();
  }
}
