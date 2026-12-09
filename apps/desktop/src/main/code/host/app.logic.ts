/**
 * Finding a project's app on this computer once its dev script starts (docs/desktop/coding.md,
 * PR 4b). T3 Code's rules (apps/server/src/preview/PortScanner.ts): a configured `previewUrl` is
 * probed as is; otherwise a listener counts only when a process we started owns it, read from the
 * system's listener table and process tree, never guessed from a port number or a log line.
 */

export type Listener = { port: number; pid: number };

/** Loopback and wildcard addresses: a server you can open on this computer. */
const LOCAL_HOST = /^(?:127\.\d+\.\d+\.\d+|0\.0\.0\.0|\*|\[::1?\]|::1?|localhost)$/;

function hostPort(address: string): { host: string; port: number } | null {
  const at = address.lastIndexOf(":");
  if (at <= 0) return null;
  const port = Number(address.slice(at + 1));
  return Number.isInteger(port) && port > 0 && port < 65_536 ? { host: address.slice(0, at), port } : null;
}

/**
 * Listening TCP sockets from Windows `netstat -ano -p TCP` (and `-p TCPv6`). The state column is
 * translated on non-English Windows, so a listener is told by its foreign address: nothing yet.
 */
export function parseNetstat(text: string): Listener[] {
  const found: Listener[] = [];
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 5 || !/^TCP/i.test(parts[0]!)) continue;
    const local = hostPort(parts[1]!);
    const pid = Number(parts.at(-1));
    if (!local || !LOCAL_HOST.test(local.host) || !/^(?:0\.0\.0\.0|\[::\]):0$/.test(parts[2]!) || !Number.isInteger(pid) || pid <= 0) continue;
    found.push({ port: local.port, pid });
  }
  return found;
}

/** Listening TCP sockets from `lsof -nP -iTCP -sTCP:LISTEN -F pn`: a `p<pid>` line, then its `n<address>` lines. */
export function parseLsof(text: string): Listener[] {
  const found: Listener[] = [];
  let pid = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("p")) pid = Number(line.slice(1)) || 0;
    else if (line.startsWith("n") && pid > 0) {
      const local = hostPort(line.slice(1).split("->")[0]!);
      if (local && LOCAL_HOST.test(local.host)) found.push({ port: local.port, pid });
    }
  }
  return found;
}

/** `pid ppid` pairs, one per line: `ps -A -o pid=,ppid=` or the same two numbers from Windows. */
export function parseProcessTable(text: string): Map<number, number> {
  const parents = new Map<number, number>();
  for (const line of text.split(/\r?\n/)) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (Number.isInteger(pid) && Number.isInteger(ppid) && pid! > 0) parents.set(pid!, ppid!);
  }
  return parents;
}

/** A process and everything under it: what a dev script started, however deep its servers sit. */
export function processTree(parents: Map<number, number>, root: number): Set<number> {
  const children = new Map<number, number[]>();
  for (const [pid, ppid] of parents) children.set(ppid, [...(children.get(ppid) ?? []), pid]);
  const tree = new Set([root]);
  const queue = [root];
  while (queue.length) for (const child of children.get(queue.shift()!) ?? []) if (!tree.has(child)) tree.add(child), queue.push(child);
  return tree;
}

/** The ports our own processes listen on, lowest first and each once (IPv4 and IPv6 share a port). */
export function ownedPorts(listeners: Listener[], tree: Set<number>): number[] {
  return [...new Set(listeners.filter((listener) => tree.has(listener.pid)).map((listener) => listener.port))].sort((a, b) => a - b);
}

/**
 * Variables that would point the app at the wrong place: T3 Code's terminal blocklist. `PORT` is
 * Mates' own (the dev server must pick its own, or the one its project file names).
 */
const BLOCKED = new Set(["PORT", "ELECTRON_RENDERER_PORT", "ELECTRON_RUN_AS_NODE", "TMUX", "TMUX_PANE", "STY", "WINDOW", "ZELLIJ", "ZELLIJ_SESSION_NAME", "ZELLIJ_PANE_ID"]);

/** What the dev script runs with: this computer's environment, minus the blocklist, plus what we know. */
export function appEnv(base: Record<string, string | undefined>, port: number | null): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(base)) if (value !== undefined && !BLOCKED.has(name.toUpperCase())) env[name] = value;
  // No browser tab of its own: the app opens in Mates.
  env.BROWSER = "none";
  if (port !== null) env.PORT = String(port);
  return env;
}

/** Lines a package manager adds when the script under it fails, which say nothing about why. */
const NOISE = /^(?:ELIFECYCLE\b|npm (?:ERR!|error) (?:A complete log|code|path|command|errno|Lifecycle|Failed at)|error Command failed|info Visit|> \S)/;

/** Why the app (or its install) stopped: its last lines that say something, without the package manager's sign-off. */
export function whyStopped(log: string | undefined): string | null {
  const lines = (log ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\x1b\[[0-9;]*m/g, "").trim())
    .filter((line) => line && !NOISE.test(line));
  return lines.slice(-2).join(" ").slice(0, 300) || null;
}
