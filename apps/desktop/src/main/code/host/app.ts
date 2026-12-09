import { spawn, type ChildProcess } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { appScript, packageApp, PROJECT_FILE, readProjectConfig } from "@muse-clone/code-templates";
import { appEnv, ownedPorts, parseLsof, parseNetstat, parseProcessTable, processTree, whyStopped, type Listener } from "./app.logic.ts";
import { exec, run, stopTree } from "./proc.ts";

/**
 * A project's app running on this computer, for its preview (docs/desktop/coding.md, PR 4b): the
 * project's own dev script, started in its folder, found by the port it listens on, and stopped
 * with everything it started. One per project, like T3 Code's one dev server per project script.
 */

type App = { child: ChildProcess | null; url: Promise<string>; setup: AbortController };
const apps = new Map<string, App>();
const log = new Map<string, string>();

/** How long one ask waits for the app before saying it's still starting (the PC call allows 120 s). */
const READY_MS = 100_000;
/** How long the app may take in all, installing included, before it's stopped. */
const START_MS = 15 * 60_000;
const POLL_MS = 1_500;

const read = (folder: string, file: string) => {
  try {
    return readFileSync(join(folder, file), "utf8");
  } catch {
    return null;
  }
};

/** Listening sockets on this computer, from the system's own tool. */
async function listeners(): Promise<Listener[]> {
  if (process.platform === "win32") {
    const [v4, v6] = await Promise.all([exec("netstat", ["-ano", "-p", "TCP"], { cwd: ".", timeoutMs: 5_000 }), exec("netstat", ["-ano", "-p", "TCPv6"], { cwd: ".", timeoutMs: 5_000 })]);
    return [...parseNetstat(v4.stdout), ...parseNetstat(v6.stdout)];
  }
  return parseLsof((await exec("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pn"], { cwd: ".", timeoutMs: 5_000 })).stdout);
}

/** Every process's parent, to tell which servers the dev script started. */
async function parents() {
  if (process.platform === "win32") {
    const table = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId)\" }"], { cwd: ".", timeoutMs: 10_000 });
    return parseProcessTable(table.stdout);
  }
  return parseProcessTable((await exec("ps", ["-A", "-o", "pid=,ppid="], { cwd: ".", timeoutMs: 5_000 })).stdout);
}

/** Whether something answers HTTP at the address: any status counts, a refused connection doesn't. */
async function answers(url: string) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1_500), redirect: "manual" });
    return true;
  } catch {
    return false;
  }
}

/** Waits for the app to listen: on its configured port, or the first port its own processes hold that answers. */
async function ready(projectId: string, child: ChildProcess, port: number | null): Promise<string> {
  const exited = new Promise<never>((_, reject) =>
    child.once("exit", () => {
      const why = whyStopped(log.get(projectId));
      reject(new Error(`The app stopped${why ? `: ${why}` : "."}`));
    }),
  );
  exited.catch(() => undefined);
  const deadline = Date.now() + START_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) return exited;
    if (port !== null) {
      if (await answers(`http://localhost:${port}/`)) return `http://localhost:${port}`;
    } else if (child.pid !== undefined) {
      const [found, table] = await Promise.all([listeners(), parents()]);
      for (const owned of ownedPorts(found, processTree(table, child.pid))) if (await answers(`http://localhost:${owned}/`)) return `http://localhost:${owned}`;
    }
    await Promise.race([new Promise((resolve) => setTimeout(resolve, POLL_MS)), exited]);
  }
  throw new Error("The app didn’t start listening in 15 minutes, so it was stopped.");
}

/** What runs the app in this folder, and its setup: the project file first, else package.json. */
function appIn(folder: string) {
  const config = readProjectConfig(read(folder, PROJECT_FILE));
  const configured = appScript(config);
  if (configured) return { ...configured, setup: config!.scripts.filter((script) => script.runOnWorktreeCreate).map((script) => script.command) };
  const files = readdirSync(folder);
  const found = packageApp(read(folder, "package.json"), files);
  if (!found) return null;
  // Its dependencies first, through the same package manager: quick when nothing changed, and it
  // mends a half-finished install, which a node_modules folder alone can't tell apart.
  const manager = found.script.command.split(" ")[0]!;
  return { ...found, setup: [`${manager} install`] };
}

/**
 * Starts the project's app, or finds the one already running, and resolves with its address.
 * Throws a sentence to show, or STILL_STARTING while it keeps going: asking again waits on it.
 */
export async function startApp(projectId: string, folder: string): Promise<string> {
  const running = apps.get(projectId);
  if (running) return waitFor(running.url);
  const app = appIn(folder);
  if (!app) throw new Error("This folder has no app to run: add a dev script to its package.json, or a play script with a previewUrl to .mates/project.json.");

  const entry: App = { child: null, url: Promise.resolve(""), setup: new AbortController() };
  apps.set(projectId, entry);
  entry.url = (async () => {
    if (app.setup.length) {
      const setup = await run(app.setup.join(" && "), { cwd: folder, timeoutMs: 10 * 60_000, signal: entry.setup.signal });
      if (setup.code !== 0) {
        const why = whyStopped(setup.output);
        throw new Error(`The project’s dependencies didn’t install${why ? `: ${why}` : "."}`);
      }
    }
    // Stopped while it installed: nothing more to start.
    if (apps.get(projectId) !== entry) throw new Error("The app was stopped.");
    const child = spawn(app.script.command, { cwd: folder, env: appEnv(process.env, app.port), shell: true, windowsHide: true, detached: process.platform !== "win32" });
    const take = (chunk: Buffer) => log.set(projectId, ((log.get(projectId) ?? "") + chunk.toString("utf8")).slice(-8_000));
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    child.on("error", (error) => take(Buffer.from(`\n${error.message}`)));
    child.on("exit", () => {
      if (apps.get(projectId)?.child === child) apps.delete(projectId);
    });
    entry.child = child;
    return ready(projectId, child, app.port);
  })();
  entry.url.catch(() => {
    if (apps.get(projectId) === entry) void stopApp(projectId);
  });
  return waitFor(entry.url);
}

/** One ask's wait: the app's address, or STILL_STARTING while it keeps going in the background. */
function waitFor(url: Promise<string>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("STILL_STARTING")), READY_MS)));
  return Promise.race([url, late]).finally(() => clearTimeout(timer));
}

/** Stops the project's app and everything it started, by the PID we spawned it with. */
export async function stopApp(projectId: string) {
  const app = apps.get(projectId);
  apps.delete(projectId);
  log.delete(projectId);
  app?.setup.abort();
  if (app?.child) await stopTree(app.child);
}

export const appsRunning = () => apps.size;

/** Stops every app: the code host is going away. */
export const stopAllApps = () => Promise.all([...apps.keys()].map(stopApp));
