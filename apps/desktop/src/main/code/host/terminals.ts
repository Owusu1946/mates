import { chmodSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { IPty } from "node-pty";
import { exec } from "./proc.ts";

/**
 * Your own terminals in a project folder on this computer (T3 Code's terminal manager,
 * apps/server/src/terminal/Manager.ts + NodePtyAdapter.ts): real shells through node-pty, in the
 * code host so native work stays out of Electron's main process. Each keeps its recent output, so
 * the drawer can close, the page reload or you switch runs, and coming back shows where it was.
 */

/** What a terminal keeps for whoever looks again: its latest output, up to this much. */
const HISTORY_CHARS = 1_000_000;
/** Output is sent in batches this often, not per byte: a busy build shouldn't flood the app. */
const FLUSH_MS = 8;

type Live = { pty: IPty; folder: string; history: string; pending: string; timer: ReturnType<typeof setTimeout> | null; exited: number | null };
const terminals = new Map<string, Live>();

export type TerminalEvents = { data(id: string, data: string): void; exit(id: string, code: number): void };

// node-pty is never bundled (electron.vite.config.ts) and ships unpacked beside the asar
// (electron-builder.yml). It's required from that unpacked folder, not through the asar: on Windows
// it loads conpty.dll and starts OpenConsole.exe from beside itself, which must be real files (as
// VS Code does).
const requireHere = createRequire(import.meta.url);
let pty: typeof import("node-pty") | null = null;
function nodePty() {
  if (pty) return pty;
  const root = dirname(requireHere.resolve("node-pty/package.json")).replace(/app\.asar([\\/])/, "app.asar.unpacked$1");
  // macOS starts shells through node-pty's spawn-helper, which must be executable (T3 Code repairs
  // the same thing: a package manager can drop the bit).
  if (process.platform === "darwin") {
    for (const helper of [join(root, "build", "Release", "spawn-helper"), join(root, "prebuilds", `darwin-${process.arch}`, "spawn-helper")]) {
      if (existsSync(helper)) chmodSync(helper, 0o755);
    }
  }
  pty = requireHere(root) as typeof import("node-pty");
  return pty;
}

let shell: Promise<{ file: string; args: string[] }> | null = null;
/** PowerShell 7 when it's installed, else Windows PowerShell; elsewhere your login shell. */
function shellToUse() {
  shell ??= (async () => {
    if (process.platform === "win32") {
      const found = await exec("where.exe", ["pwsh.exe"], { cwd: process.cwd(), timeoutMs: 5_000 }).catch(() => null);
      return { file: found?.code === 0 ? "pwsh.exe" : "powershell.exe", args: ["-NoLogo"] };
    }
    // A login shell, so your own PATH (nvm, Homebrew) is there as in your own terminal.
    return { file: process.env.SHELL || "/bin/bash", args: ["-l"] };
  })();
  return shell;
}

/** The environment a shell starts with: yours, minus what only Electron should see, plus colour. */
function shellEnv() {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !key.startsWith("ELECTRON_")) env[key] = value;
  return { ...env, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "Mates" };
}

/**
 * Opens a terminal in `folder`, or finds the one already open with this id. Answers with what it
 * has printed so far (empty when new), and whether it has already exited.
 */
export async function openTerminal(id: string, folder: string, size: { cols: number; rows: number }, events: TerminalEvents) {
  const open = terminals.get(id);
  if (open) {
    resizeTerminal(id, size.cols, size.rows);
    return { history: open.history, exited: open.exited };
  }
  const { file, args } = await shellToUse();
  const child = nodePty().spawn(file, args, { name: "xterm-256color", cols: size.cols, rows: size.rows, cwd: folder, env: shellEnv() });
  const live: Live = { pty: child, folder, history: "", pending: "", timer: null, exited: null };
  terminals.set(id, live);
  const flush = () => {
    live.timer = null;
    if (!live.pending) return;
    events.data(id, live.pending);
    live.pending = "";
  };
  child.onData((data) => {
    live.history = (live.history + data).slice(-HISTORY_CHARS);
    live.pending += data;
    live.timer ??= setTimeout(flush, FLUSH_MS);
  });
  child.onExit(({ exitCode }) => {
    flush();
    live.exited = exitCode;
    events.exit(id, exitCode);
  });
  return { history: "", exited: null };
}

export function writeTerminal(id: string, data: string) {
  const live = terminals.get(id);
  if (live && live.exited === null) live.pty.write(data);
}

export function resizeTerminal(id: string, cols: number, rows: number) {
  const live = terminals.get(id);
  if (!live || live.exited !== null || cols < 2 || rows < 1) return;
  try {
    live.pty.resize(Math.floor(cols), Math.floor(rows));
  } catch {
    // It exited between the check and the resize.
  }
}

/** Closes a terminal and what it started: its own process, by the id it was given (T3 Code's rule). */
export function closeTerminal(id: string) {
  const live = terminals.get(id);
  if (!live) return;
  terminals.delete(id);
  if (live.timer) clearTimeout(live.timer);
  if (live.exited === null) {
    try {
      live.pty.kill();
    } catch {
      // Already gone.
    }
  }
}

export function closeAllTerminals() {
  for (const id of [...terminals.keys()]) closeTerminal(id);
}

/** Terminals still open (exited ones count until they're closed: their output is still there). */
export const terminalsOpen = () => terminals.size;
