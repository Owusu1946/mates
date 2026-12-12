import type { NotificationTarget } from "@muse-clone/client-core";
import type * as Electron from "electron";


export const SUMMON_WIDTH = 680;
export const SUMMON_MIN_HEIGHT = 96;
export const SUMMON_MAX_HEIGHT = 520;
const FROM_TOP = 0.22;

export type Area = { x: number; y: number; width: number; height: number };

export function summonHeight(measured: unknown): number {
  const value = typeof measured === "number" && Number.isFinite(measured) ? Math.ceil(measured) : SUMMON_MIN_HEIGHT;
  return Math.min(Math.max(value, SUMMON_MIN_HEIGHT), SUMMON_MAX_HEIGHT);
}

export function summonBounds(workArea: Area, height: number): Area {
  const width = Math.min(SUMMON_WIDTH, workArea.width - 32);
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + workArea.height * FROM_TOP),
    width,
    height: Math.min(height, workArea.height),
  };
}

export function summonShortcuts(platform: NodeJS.Platform | string): string[] {
  return platform === "darwin" ? ["Alt+Space", "Command+Shift+Space"] : ["Alt+Space", "Control+Shift+Space"];
}

export function shortcutLabel(accelerator: string, platform: NodeJS.Platform | string): string {
  if (platform !== "darwin") return accelerator.replace("Control", "Ctrl");
  return accelerator.replace("Command+", "⌘").replace("Shift+", "⇧").replace("Alt+", "⌥");
}

export function summonOptions(preload: string): Electron.BrowserWindowConstructorOptions {
  return {
    width: SUMMON_WIDTH,
    height: SUMMON_MIN_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    backgroundColor: "#00000000",
    webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  };
}

export type SummonHandoff = { mateId: string | null };


export type Handoff = SummonHandoff | { mateId: null; target: NotificationTarget };


export function parseHandoff(value: unknown): SummonHandoff | null {
  if (typeof value !== "object" || value === null) return null;
  const { mateId } = value as Record<string, unknown>;
  if (mateId === null || mateId === undefined) return { mateId: null };
  return typeof mateId === "string" && /^[\w-]{1,64}$/.test(mateId) ? { mateId } : null;
}
