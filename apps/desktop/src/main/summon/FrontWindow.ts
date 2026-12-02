import { type ChildProcessWithoutNullStreams, execFile, spawn } from "node:child_process";
import * as Electron from "electron";
import { parseFrontWindow, type FrontWindow } from "./ScreenContext.logic.ts";

/**
 * The window you were working in when you opened the bar: the topmost real window that isn't
 * Mates (the bar, the notch and the glow are all ours, so they're skipped). Its app, title and
 * place on screen (in the same points as Electron's screen), with no native module: on Windows a
 * small PowerShell helper that stays up while the eye is on, on a Mac the window list through JXA.
 */

/** Past this, the capture goes ahead without knowing the window: the whole screen still helps. */
const LOOKUP_MS = 2_500;

const WINDOWS_HELPER = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class MatesFront {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  static readonly string[] Shell = { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd" };
  public static void Aware() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {} }
  public static string Front(uint skip) {
    string found = null;
    EnumWindows((h, p) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int ex = GetWindowLong(h, -20);
      if ((ex & 0x80) != 0 || (ex & 0x08000000) != 0) return true;
      int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == skip) return true;
      var cls = new StringBuilder(256); GetClassName(h, cls, 256);
      if (Array.IndexOf(Shell, cls.ToString()) >= 0) return true;
      RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true;
      if (r.R - r.L < 80 || r.B - r.T < 80) return true;
      var title = new StringBuilder(512); GetWindowText(h, title, 512);
      found = pid + "\t" + r.L + "\t" + r.T + "\t" + (r.R - r.L) + "\t" + (r.B - r.T) + "\t" + title.ToString().Replace("\t", " ");
      return false;
    }, IntPtr.Zero);
    return found;
  }
}
'@
[MatesFront]::Aware()
[Console]::Out.WriteLine('{"ready":true}')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $found = [MatesFront]::Front([uint32]$line)
    if (-not $found) { [Console]::Out.WriteLine('{}'); continue }
    $parts = $found.Split([char]9)
    $process = Get-Process -Id ([int]$parts[0]) -ErrorAction SilentlyContinue
    $app = if ($process -and $process.Description) { $process.Description } elseif ($process) { $process.ProcessName } else { '' }
    [Console]::Out.WriteLine((@{ app = $app; process = $(if ($process) { $process.ProcessName } else { '' }); title = $parts[5]; x = [int]$parts[1]; y = [int]$parts[2]; width = [int]$parts[3]; height = [int]$parts[4] } | ConvertTo-Json -Compress))
  } catch { [Console]::Out.WriteLine('{}') }
}
`;

const MAC_LOOKUP = `
ObjC.import("CoreGraphics");
function run(argv) {
  const skip = Number(argv[0]);
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, $.kCGNullWindowID))) || [];
  for (const window of list) {
    const bounds = window.kCGWindowBounds || {};
    if (window.kCGWindowLayer !== 0 || window.kCGWindowOwnerPID === skip || window.kCGWindowAlpha === 0) continue;
    if ((bounds.Width || 0) < 80 || (bounds.Height || 0) < 80) continue;
    return JSON.stringify({ app: window.kCGWindowOwnerName || "", process: window.kCGWindowOwnerName || "", title: window.kCGWindowName || "", x: bounds.X, y: bounds.Y, width: bounds.Width, height: bounds.Height });
  }
  return "{}";
}`;

/** The Windows helper: one PowerShell, started when first needed, answering one line per question. */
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

  async ask(pid: number): Promise<string | null> {
    if (!(await this.warm()) || !this.child) return null;
    const child = this.child;
    return new Promise((resolve) => {
      this.waiting.push(resolve);
      child.stdin.write(`${pid}\n`);
    });
  }

  stop() {
    this.child?.kill();
  }
}

const windowsHelper = process.platform === "win32" ? new WindowsHelper() : null;
Electron.app.on("will-quit", () => windowsHelper?.stop());

/** Starts the lookup early (when the eye turns on), so asking doesn't wait for it to start. */
export function warmFrontWindow() {
  void windowsHelper?.warm();
}

function lookup(): Promise<string | null> {
  if (windowsHelper) return windowsHelper.ask(process.pid);
  if (process.platform === "darwin")
    return new Promise((resolve) => {
      execFile("osascript", ["-l", "JavaScript", "-e", MAC_LOOKUP, String(process.pid)], { timeout: LOOKUP_MS }, (error, stdout) => resolve(error ? null : stdout.trim()));
    });
  return Promise.resolve(null);
}

export async function frontWindow(): Promise<FrontWindow | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), LOOKUP_MS));
  const found = parseFrontWindow(await Promise.race([lookup().catch(() => null), timeout]));
  // Windows reports real pixels; everything else here works in the screen's points.
  if (found && process.platform === "win32") return { ...found, bounds: Electron.screen.screenToDipRect(null, found.bounds) };
  return found;
}
