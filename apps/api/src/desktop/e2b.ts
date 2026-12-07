import { randomInt } from "node:crypto";
import {
  AuthenticationError,
  CommandExitError,
  GuestUnresponsiveError,
  InvalidArgumentError,
  NotFoundError,
  RateLimitError,
  Sandbox,
  SandboxError,
  ServiceBusyError,
  TemplateError,
  TimeoutError,
} from "e2b";
import { flattenElements, type RawNode } from "./elements.js";
import type { Desktop, MouseButton, ScreenElement } from "./types.js";

export const NOVNC_PORT = 6080;
export const LIVE_URL_SECONDS = 10 * 60;
const USER = "user";
const HOME = "/home/user";
const OUTPUT_CHARS = 4_000;
const REQUEST_TIMEOUT_MS = 60_000;
const PAUSE_REQUEST_TIMEOUT_MS = 180_000;
const PAUSE_ATTEMPTS = 3;

export const setting = (name: string) => process.env[name]?.trim().replace(/^(["'])(.*)\1$/, "$2").trim() || undefined;
export const e2bConfigured = () => !!setting("E2B_API_KEY") && !!setting("E2B_TEMPLATE");
const templateName = () => setting("E2B_TEMPLATE")!;
export const sandboxTimeoutMs = () => Math.min(Math.max(Number(setting("E2B_TIMEOUT_MS")) || 15 * 60_000, 60_000), 24 * 60 * 60_000);
const api = (requestTimeoutMs = REQUEST_TIMEOUT_MS) => ({ apiKey: setting("E2B_API_KEY"), requestTimeoutMs });

const SETUP_ERROR = "The computer isn't set up right on our side. We've been told; try again later.";

export function setupError(error: unknown) {
  if (error instanceof AuthenticationError || error instanceof InvalidArgumentError || error instanceof TemplateError) return true;
  const status = (error as { statusCode?: number } | null)?.statusCode;
  return error instanceof SandboxError && !(error instanceof NotFoundError) && [400, 401, 403, 404].includes(status ?? 0);
}

export function desktopError(error: unknown): string {
  if (error instanceof RateLimitError || error instanceof ServiceBusyError) return "The computer service is busy right now. Try again in a minute.";
  if (error instanceof NotFoundError) return "This computer no longer exists. A new one will be set up next time.";
  if (error instanceof TimeoutError) return "The computer took too long to answer. Try again in a minute.";
  if (setupError(error)) return SETUP_ERROR;
  if (error instanceof SandboxError) return "The computer service had a problem. Try again in a minute.";
  return error instanceof Error && error.message.length < 200 ? error.message : "The computer couldn't be reached.";
}

export const desktopGone = (error: unknown) => error instanceof NotFoundError;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function retryOnce<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof GuestUnresponsiveError) throw error;
    await sleep(2_000);
    return work();
  }
}

const connections = new Map<string, { sandbox: Sandbox; at: number }>();
const CONNECTION_MS = 5 * 60_000;
async function connected(providerId: string): Promise<Sandbox> {
  const cached = connections.get(providerId);
  if (cached && Date.now() - cached.at < CONNECTION_MS) return cached.sandbox;
  const sandbox = await retryOnce(() => Sandbox.connect(providerId, api()));
  connections.set(providerId, { sandbox, at: Date.now() });
  return sandbox;
}

export type CommandOutput = { code: number; stdout: string; stderr: string };

export async function run(sandbox: Pick<Sandbox, "commands">, command: string, timeoutSeconds = 30): Promise<CommandOutput> {
  try {
    const result = await sandbox.commands.run(command, { user: USER, cwd: HOME, envs: { DISPLAY: ":0" }, timeoutMs: timeoutSeconds * 1000 });
    return { code: result.exitCode, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    if (error instanceof CommandExitError) return { code: error.exitCode, stdout: error.stdout, stderr: error.stderr };
    throw error;
  }
}

export function sandboxIdempotencyKey(userId: string, now = Date.now()): string {
  return `mates-${userId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(-24)}-${now.toString(36)}`;
}

export async function createDesktopSandbox(userId: string): Promise<{ providerId: string; snapshot: string }> {
  const template = templateName();
  const idempotencyKey = sandboxIdempotencyKey(userId);
  const sandbox = await retryOnce(() =>
    Sandbox.create(template, {
      ...api(),
      idempotencyKey,
      timeoutMs: sandboxTimeoutMs(),
      lifecycle: { onTimeout: "pause", autoResume: false },
      metadata: { app: "mates", env: process.env.NODE_ENV === "production" ? "prod" : "dev", user: userId.slice(-32) },
      allowInternetAccess: true,
      network: { allowPublicTraffic: true },
    }),
  );
  return { providerId: sandbox.sandboxId, snapshot: template };
}

export async function startDesktop(providerId: string): Promise<Desktop> {
  let sandbox: Sandbox;
  try {
    sandbox = await retryOnce(() => Sandbox.connect(providerId, { ...api(), timeoutMs: sandboxTimeoutMs() }));
  } catch (error) {
    if (!(error instanceof GuestUnresponsiveError)) throw error;
    sandbox = await Sandbox.connect(providerId, { ...api(), timeoutMs: sandboxTimeoutMs(), onResume: "reboot" });
  }
  connections.set(providerId, { sandbox, at: Date.now() });
  if ((await run(sandbox, "mates-desktop status", 15)).code !== 0) {
    const started = await run(sandbox, "mates-desktop start", 120);
    if (started.code !== 0) throw new Error("The computer's screen didn't start. Try again in a minute.");
  }
  return wrap(sandbox);
}

export async function keepDesktopAlive(providerId: string) {
  await Sandbox.setTimeout(providerId, sandboxTimeoutMs(), api());
}

export async function attachDesktop(providerId: string): Promise<Desktop> {
  return wrap(await connected(providerId));
}

export async function stopDesktop(providerId: string) {
  connections.delete(providerId);
  for (let attempt = 1; ; attempt++) {
    try {
      await Sandbox.pause(providerId, api(PAUSE_REQUEST_TIMEOUT_MS));
      return;
    } catch (error) {
      if (error instanceof NotFoundError) return;
      if (error instanceof ServiceBusyError && attempt < PAUSE_ATTEMPTS) {
        await sleep(5_000);
        continue;
      }
      throw error;
    }
  }
}

export async function deleteDesktop(providerId: string) {
  connections.delete(providerId);
  await Sandbox.kill(providerId, api());
}

export async function desktopState(providerId: string): Promise<string | undefined> {
  try {
    const info = await retryOnce(() => Sandbox.getInfo(providerId, api()));
    return info.state === "running" ? "started" : info.state === "paused" ? "stopped" : info.state;
  } catch (error) {
    if (desktopGone(error)) return "gone";
    throw error;
  }
}

const PASSWORD_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export function livePassword() {
  return Array.from({ length: 8 }, () => PASSWORD_CHARS[randomInt(PASSWORD_CHARS.length)]).join("");
}

export function liveViewUrl(host: string, password: string, viewOnly: boolean) {
  const page = new URL(`https://${host}/vnc.html`);
  page.searchParams.set("autoconnect", "true");
  page.searchParams.set("resize", "scale");
  page.searchParams.set("reconnect", "true");
  page.searchParams.set("show_dot", "true");
  if (viewOnly) page.searchParams.set("view_only", "true");
  page.searchParams.set("password", password);
  return page.toString();
}

export async function liveUrl(providerId: string, viewOnly: boolean): Promise<{ url: string; token: string; expiresAt: number }> {
  const sandbox = await connected(providerId);
  const password = livePassword();
  const set = await run(sandbox, `mates-desktop password ${viewOnly ? "view" : "control"} ${password}`, 15);
  if (set.code !== 0) throw new Error("The live view couldn't be set up.");
  return { url: liveViewUrl(sandbox.getHost(NOVNC_PORT), password, viewOnly), token: `${viewOnly ? "view" : "control"}:${password}`, expiresAt: Date.now() + LIVE_URL_SECONDS * 1000 };
}

export async function expireLiveUrl(providerId: string, token: string) {
  const [role] = token.split(":");
  if (role !== "view" && role !== "control") return;
  const sandbox = await connected(providerId);
  await run(sandbox, `mates-desktop password ${role} ${livePassword()}`, 15);
  if (role === "control") await run(sandbox, "mates-desktop disconnect", 15);
}

export function shellQuote(text: string) {
  if (!text) return "''";
  if (!/[^\w@%+=:,./-]/.test(text)) return text;
  return `'${text.replace(/'/g, `'"'"'`)}'`;
}

const KEYS: Record<string, string> = {
  alt: "alt", backspace: "BackSpace", capslock: "Caps_Lock", caps_lock: "Caps_Lock", cmd: "super", command: "super", control: "ctrl", ctrl: "ctrl",
  del: "Delete", delete: "Delete", down: "Down", end: "End", enter: "Return", esc: "Escape", escape: "Escape", home: "Home", insert: "Insert",
  left: "Left", menu: "Menu", meta: "super", option: "alt", pagedown: "Next", page_down: "Next", pageup: "Prior", page_up: "Prior",
  return: "Return", right: "Right", shift: "shift", space: "space", super: "super", tab: "Tab", up: "Up", win: "super", windows: "super",
  plus: "plus", minus: "minus",
};

export function xdotoolKey(key: string): string | null {
  const trimmed = key.trim();
  if (trimmed === "+") return "plus";
  if (trimmed === "-") return "minus";
  const mapped = KEYS[trimmed.toLowerCase()] ?? (/^f([1-9]|1[0-2])$/i.test(trimmed) ? trimmed.toUpperCase() : trimmed);
  return /^[A-Za-z0-9_]+$/.test(mapped) || /^[!-~]$/.test(mapped) ? mapped : null;
}

export function keyCombo(keys: string[]): string {
  const mapped = keys.map(xdotoolKey);
  if (!mapped.length || mapped.some((key) => key === null)) throw new Error(`That key isn't one the computer knows: ${keys.join("+")}`);
  return shellQuote(mapped.join("+"));
}

const BUTTON: Record<MouseButton, number> = { left: 1, middle: 2, right: 3 };
const SCROLL: Record<"up" | "down" | "left" | "right", number> = { up: 4, down: 5, left: 6, right: 7 };
const int = (value: number) => Math.max(0, Math.round(value));

export const SESSION = String.raw`export DBUS_SESSION_BUS_ADDRESS="$(tr '\0' '\n' < /proc/$(pgrep -f xfce4-session | head -1)/environ 2>/dev/null | sed -n 's/^DBUS_SESSION_BUS_ADDRESS=//p')";`;

const recordingName = (label: string) => `${label.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "recording"}-${Date.now().toString(36)}`;

export function wrap(sandbox: Pick<Sandbox, "sandboxId" | "commands"> & Partial<Pick<Sandbox, "files">>): Desktop {
  const sh = (command: string, timeoutSeconds?: number) => run(sandbox, command, timeoutSeconds);
  const act = async (command: string) => {
    const result = await sh(command, 30);
    if (result.code !== 0) throw new Error(`The computer didn't do that: ${(result.stderr || result.stdout).trim().slice(0, 160)}`);
  };
  return {
    id: sandbox.sandboxId,
    async screenshot() {
      const file = `/tmp/mates-shot-${Date.now().toString(36)}${randomInt(1e6)}.jpg`;
      const shot = await retryOnce(() => sh(`scrot -p -q 70 ${file} && base64 -w0 ${file}; rm -f ${file}`, 30));
      const jpegBase64 = shot.stdout.trim();
      if (shot.code !== 0 || !jpegBase64) throw new Error("The computer returned an empty screenshot.");
      return { jpegBase64, width: 1024, height: 768 };
    },
    async elements(limit = 150) {
      // Only the app in front: the whole desktop's tree breaks on a spreadsheet, whose grid reports
      // 2^31 children. Deep first, then shallower if a huge control still trips it; never a stall.
      const work = async () => {
        const front = await sh("xdotool getactivewindow getwindowpid 2>/dev/null || xdotool getwindowfocus getwindowpid 2>/dev/null", 5);
        const pid = Number(front.stdout.trim());
        for (const depth of [14, 8]) {
          const tree = await sh(`${SESSION} mates-a11y ${pid > 0 ? `--pid ${pid} --depth ${depth}` : "--depth 6"}`, 10).catch(() => null);
          if (!tree || tree.code !== 0) continue;
          try {
            return flattenElements(JSON.parse(tree.stdout) as RawNode, limit);
          } catch {
          }
        }
        return [];
      };
      return Promise.race([work().catch(() => [] as ScreenElement[]), new Promise<ScreenElement[]>((resolve) => setTimeout(() => resolve([]), 8_000))]);
    },
    async move(x, y) { await act(`xdotool mousemove ${int(x)} ${int(y)}`); },
    async click(x, y, options = {}) {
      await act(`xdotool mousemove ${int(x)} ${int(y)} click ${options.double ? "--repeat 2 " : ""}${BUTTON[options.button ?? "left"]}`);
    },
    async drag(fromX, fromY, toX, toY) {
      await act(`xdotool mousemove ${int(fromX)} ${int(fromY)} mousedown 1 mousemove ${int(toX)} ${int(toY)} mouseup 1`);
    },
    async scroll(x, y, direction, amount = 3) {
      await act(`xdotool mousemove ${int(x)} ${int(y)} click --repeat ${Math.min(Math.max(int(amount), 1), 50)} ${SCROLL[direction]}`);
    },
    async type(text, delayMs = 0) {
      for (let i = 0; i < text.length; i += 200) {
        await act(`xdotool type --delay ${Math.min(Math.max(int(delayMs), 0), 500) || 8} -- ${shellQuote(text.slice(i, i + 200))}`);
      }
    },
    async press(key, modifiers) { await act(`xdotool key ${keyCombo([...(modifiers ?? []), key])}`); },
    async hotkey(keys) { await act(`xdotool key ${keyCombo(keys.split("+"))}`); },
    async exec(command, timeoutSeconds = 120) {
      const result = await sh(`${SESSION} ${command}`, timeoutSeconds);
      const output = [result.stdout, result.stderr].filter(Boolean).join("\n");
      return { code: result.code, output: output.length > OUTPUT_CHARS ? `…${output.slice(-OUTPUT_CHARS)}` : output };
    },
    ...(sandbox.files ? { readFile: (path: string) => sandbox.files!.read(path, { format: "bytes" }) } : {}),
    async caption(text) {
      const command = text === null ? "rm -f /tmp/mates-caption" : `echo ${Buffer.from(text.slice(0, 120), "utf8").toString("base64")} | base64 -d > /tmp/mates-caption`;
      await sh(command, 10).catch(() => undefined);
    },
    async startRecording(label) {
      const name = recordingName(label);
      const file = `${HOME}/Mates/recordings/${name}.mp4`;
      const started = await sh(
        `mkdir -p ${HOME}/Mates/recordings && (setsid ffmpeg -nostdin -loglevel error -f x11grab -framerate 5 -video_size 1024x768 -i :0 -c:v libx264 -preset ultrafast -pix_fmt yuv420p ${file} >/tmp/${name}.log 2>&1 < /dev/null & echo $! > /tmp/${name}.pid)`,
        15,
      ).catch(() => null);
      return started?.code === 0 ? name : null;
    },
    async stopRecording(id) {
      if (!/^[a-z0-9-]+$/.test(id)) return null;
      const stopped = await sh(
        `pid=$(cat /tmp/${id}.pid 2>/dev/null) && kill -INT "$pid" 2>/dev/null; for i in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done; test -s ${HOME}/Mates/recordings/${id}.mp4 && echo ${HOME}/Mates/recordings/${id}.mp4`,
        15,
      ).catch(() => null);
      return stopped?.stdout.trim() || null;
    },
  };
}
