import { spawn, type ChildProcess } from "node:child_process";

export type Result = { code: number; output: string };

/** Output kept per command: the tail, which is where errors are. */
const KEEP = 64_000;

/**
 * Stops a process and everything it started, by the PID we spawned it with, never by name
 * (T3 Code's rule: "kill only a PID you captured at spawn"). Windows has no process groups to
 * signal, so its tree goes through taskkill.
 */
export function stopTree(child: ChildProcess): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  // Resolves once it's gone (or after a few seconds regardless), so its open files are let go.
  const gone = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 5_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on("error", () => {});
  else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  }
  return gone;
}

/** Runs a command line in `cwd` through the system shell, with its own process group. */
export function run(command: string, options: { cwd: string; env?: Record<string, string>; timeoutMs?: number; signal?: AbortSignal; onLine?: (line: string) => void }): Promise<Result> {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd: options.cwd, env: { ...process.env, ...options.env }, shell: true, windowsHide: true, detached: process.platform !== "win32" });
    let output = "";
    let pending = "";
    const take = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      output = (output + text).slice(-KEEP);
      if (!options.onLine) return;
      const lines = (pending + text).split(/\r?\n/);
      pending = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) options.onLine(line);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    const stop = () => void stopTree(child);
    const timer = options.timeoutMs ? setTimeout(stop, options.timeoutMs) : undefined;
    options.signal?.addEventListener("abort", stop, { once: true });
    const finish = (code: number) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", stop);
      resolve({ code, output });
    };
    child.on("error", (error) => {
      output += `\n${error.message}`;
      finish(1);
    });
    child.on("close", (code) => finish(code ?? 1));
  });
}

/** Runs a program with arguments, no shell: for git and anything that takes a path or a ref. */
export function exec(file: string, args: string[], options: { cwd: string; env?: Record<string, string>; timeoutMs?: number; input?: string }): Promise<Result & { stdout: string }> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd: options.cwd, env: { ...process.env, ...options.env }, windowsHide: true });
    // stdout whole (a diff, a ref); stderr only for saying what went wrong.
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
    child.stderr?.on("data", (chunk: Buffer) => (stderr = (stderr + chunk.toString("utf8")).slice(-KEEP)));
    const timer = options.timeoutMs ? setTimeout(() => stopTree(child), options.timeoutMs) : undefined;
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: 1, stdout, output: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, output: `${stdout}${stderr}`.slice(-KEEP) });
    });
    if (options.input !== undefined) child.stdin?.end(options.input);
  });
}
