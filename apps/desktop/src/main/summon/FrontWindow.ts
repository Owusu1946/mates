import { type ChildProcessWithoutNullStreams, execFile, spawn } from "node:child_process";
import * as Electron from "electron";
import { parseFrontWindow, type FrontWindow } from "./ScreenContext.logic.ts";
import { WINDOWS_HELPER } from "./windowsHelper.ps1.ts";


const LOOKUP_MS = 2_500;

const MAC_LOOKUP = `
ObjC.import("CoreGraphics");
function run(argv) {
  const skip = Number(argv[0]);
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, $.kCGNullWindowID))) || [];
  for (const window of list) {
    const bounds = window.kCGWindowBounds || {};
    if (window.kCGWindowLayer !== 0 || window.kCGWindowOwnerPID === skip || window.kCGWindowAlpha === 0) continue;
    if ((bounds.Width || 0) < 80 || (bounds.Height || 0) < 80) continue;
    return JSON.stringify({ app: window.kCGWindowOwnerName || "", process: window.kCGWindowOwnerName || "", handle: String(window.kCGWindowOwnerPID), title: window.kCGWindowName || "", x: bounds.X, y: bounds.Y, width: bounds.Width, height: bounds.Height });
  }
  return "{}";
}`;

class WindowsHelper {
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private waiting: ((line: string | null) => void)[] = [];
  private ready: Promise<boolean> | null = null;

  warm() {
    this.ready ??= new Promise((resolve) => {
      const encoded = Buffer.from(WINDOWS_HELPER, "utf16le").toString("base64");
      const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], { windowsHide: true });
      this.child = child;
      this.waiting.push((line) => resolve(line !== null));
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        this.buffer += chunk;
        let end: number;
        while ((end = this.buffer.indexOf("\n")) >= 0) {
          const line = this.buffer.slice(0, end).trim();
          this.buffer = this.buffer.slice(end + 1);
          this.waiting.shift()?.(line);
        }
      });
      const gone = () => {
        this.child = null;
        this.ready = null;
        this.buffer = "";
        for (const waiter of this.waiting.splice(0)) waiter(null);
      };
      child.on("exit", gone);
      child.on("error", gone);
    });
    return this.ready;
  }

  async ask(question: string): Promise<string | null> {
    if (!(await this.warm()) || !this.child) return null;
    const child = this.child;
    return new Promise((resolve) => {
      this.waiting.push(resolve);
      child.stdin.write(`${question}\n`);
    });
  }

  stop() {
    this.child?.kill();
  }
}

export const windowsHelper = process.platform === "win32" ? new WindowsHelper() : null;
Electron.app.on("will-quit", () => windowsHelper?.stop());

export function warmFrontWindow() {
  void windowsHelper?.warm();
}

function lookup(): Promise<string | null> {
  if (windowsHelper) return windowsHelper.ask(`front ${process.pid}`);
  if (process.platform === "darwin")
    return new Promise((resolve) => {
      execFile("osascript", ["-l", "JavaScript", "-e", MAC_LOOKUP, String(process.pid)], { timeout: LOOKUP_MS }, (error, stdout) => resolve(error ? null : stdout.trim()));
    });
  return Promise.resolve(null);
}

export async function frontWindow(): Promise<FrontWindow | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), LOOKUP_MS));
  const found = parseFrontWindow(await Promise.race([lookup().catch(() => null), timeout]));
  if (found && process.platform === "win32") return { ...found, bounds: Electron.screen.screenToDipRect(null, found.bounds) };
  return found;
}
