import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as Electron from "electron";
import { windowsHelper } from "./FrontWindow.ts";
import type { FrontWindow } from "./ScreenContext.logic.ts";
import { parseRead, type ScreenRead } from "./ScreenText.logic.ts";
import { READ_BUDGET_MS, READ_MAX_ITEMS } from "./windowsHelper.ps1.ts";


const WAIT_MS = READ_BUDGET_MS + 1_200;

let askedMac = false;

function macReader(): string | null {
  const path = Electron.app.isPackaged ? join(process.resourcesPath, "ScreenText") : join(Electron.app.getAppPath(), "native", "mac", "bin", "ScreenText");
  return existsSync(path) ? path : null;
}

function readLine(front: FrontWindow): Promise<string | null> | { unavailable: "permission" | "none" } {
  if (!front.handle) return { unavailable: "none" };
  if (windowsHelper) return windowsHelper.ask(`read ${front.handle}`);
  if (process.platform !== "darwin") return { unavailable: "none" };
  if (!Electron.systemPreferences.isTrustedAccessibilityClient(false)) {
    if (!askedMac) Electron.systemPreferences.isTrustedAccessibilityClient(true);
    askedMac = true;
    return { unavailable: "permission" };
  }
  const reader = macReader();
  if (!reader) return { unavailable: "none" };
  const { x, y, width, height } = front.bounds;
  const args = [front.handle, x, y, width, height, READ_BUDGET_MS, READ_MAX_ITEMS].map((n) => String(Math.round(Number(n))));
  return new Promise((resolve) => {
    execFile(reader, args, { timeout: WAIT_MS, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => resolve(error ? null : stdout.trim()));
  });
}

export async function readScreenText(front: FrontWindow): Promise<ScreenRead | { unavailable: "permission" | "none" }> {
  const line = readLine(front);
  if (!(line instanceof Promise)) return line;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), WAIT_MS));
  const toPoints = process.platform === "win32" ? (rect: Electron.Rectangle) => Electron.screen.screenToDipRect(null, rect) : undefined;
  return parseRead(await Promise.race([line.catch(() => null), timeout]), toPoints) ?? { unavailable: "none" };
}
