import type * as Electron from "electron";

// Electron exposes no notch geometry. Infer it from the built-in screen and menu-bar height.

export type Area = { x: number; y: number; width: number; height: number };
export type DisplayLike = { internal?: boolean; bounds: Area; workArea: Area };
export type Notch = { width: number; height: number };

export const DEFAULT_NOTCH_WIDTH = 182;
const NOTCHED_MENU_BAR = 30;

export const NOTCH_CANVAS = { width: 720, height: 560 } as const;

export function detectNotch(display: DisplayLike, platform: string, env: { force?: boolean; width?: string } = {}): Notch | null {
  const menuBar = display.workArea.y - display.bounds.y;
  const width = Number(env.width);
  const notchWidth = Number.isFinite(width) && width >= 120 && width <= 320 ? Math.round(width) : DEFAULT_NOTCH_WIDTH;
  if (env.force) return { width: notchWidth, height: menuBar >= 20 ? menuBar : 32 };
  if (platform !== "darwin" || !display.internal || menuBar < NOTCHED_MENU_BAR) return null;
  return { width: notchWidth, height: menuBar };
}

export function rememberNotch(seen: Map<number, { size: string; notch: Notch }>, display: DisplayLike & { id: number }, detected: Notch | null): Notch | null {
  const size = `${display.bounds.width}x${display.bounds.height}`;
  if (detected) {
    seen.set(display.id, { size, notch: detected });
    return detected;
  }
  const known = seen.get(display.id);
  return known && known.size === size ? known.notch : null;
}

export const drifted = (actual: Area, target: Area) => actual.x !== target.x || actual.y !== target.y || actual.width !== target.width || actual.height !== target.height;

export function notchCanvasBounds(display: DisplayLike): Area {
  const width = Math.min(NOTCH_CANVAS.width, display.bounds.width);
  return { x: Math.round(display.bounds.x + (display.bounds.width - width) / 2), y: display.bounds.y, width, height: NOTCH_CANVAS.height };
}

export function notchOptions(preload: string, platform: string): Electron.BrowserWindowConstructorOptions {
  return {
    ...NOTCH_CANVAS,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    ...(platform === "darwin" ? { type: "panel" as const } : {}),
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  };
}
