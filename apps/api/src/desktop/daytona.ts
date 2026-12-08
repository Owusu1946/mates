import { Daytona, DaytonaError, DaytonaNotFoundError, DaytonaRateLimitError, type Sandbox } from "@daytonaio/sdk";
import { flattenElements, type RawNode } from "./elements.js";
import type { Desktop, ScreenElement } from "./types.js";

export const NOVNC_PORT = 6080;
export const LIVE_URL_SECONDS = 10 * 60;
const START_TIMEOUT_S = 90;
const ARCHIVED_START_TIMEOUT_S = 300;
const STOP_TIMEOUT_S = 60;
const OUTPUT_CHARS = 4_000;

export const daytonaConfigured = () => !!process.env.DAYTONA_API_KEY && !!process.env.DAYTONA_SNAPSHOT;
const snapshotName = () => process.env.DAYTONA_SNAPSHOT!;

let client: Daytona | undefined;
const daytona = () =>
  (client ??= new Daytona({ apiKey: process.env.DAYTONA_API_KEY, target: process.env.DAYTONA_TARGET || "eu", requestTimeoutMs: 60_000 }));

export function desktopError(error: unknown): string {
  if (error instanceof DaytonaRateLimitError) return "The computer service is busy right now. Try again in a minute.";
  if (error instanceof DaytonaNotFoundError) return "This computer no longer exists. A new one will be set up next time.";
  if (error instanceof DaytonaError) return "The computer service had a problem. Try again in a minute.";
  return error instanceof Error && error.message.length < 200 ? error.message : "The computer couldn't be reached.";
}

async function retryOnce<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof DaytonaNotFoundError) throw error;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    return work();
  }
}

export async function createDesktopSandbox(userId: string): Promise<{ providerId: string; snapshot: string }> {
  const snapshot = snapshotName();
  const sandbox = await retryOnce(() =>
    daytona().create({
      snapshot,
      name: `mates-${userId.replace(/[^a-zA-Z0-9]/g, "").slice(-24)}-${Date.now().toString(36)}`,
      labels: { app: "mates", env: process.env.NODE_ENV === "production" ? "prod" : "dev", user: userId.slice(-32) },
      public: false,
      autoStopInterval: 15,
      autoArchiveInterval: 7 * 24 * 60,
      autoDeleteInterval: -1,
    }, { timeout: ARCHIVED_START_TIMEOUT_S }),
  );
  return { providerId: sandbox.id, snapshot };
}

const sandboxOf = (providerId: string) => retryOnce(() => daytona().get(providerId));

export const desktopGone = (error: unknown) => error instanceof DaytonaNotFoundError;

async function settle(sandbox: Sandbox, seconds: number) {
  const deadline = Date.now() + seconds * 1000;
  while (["stopping", "archiving", "pausing", "resizing", "snapshotting", "restoring", "pending_build", "building_snapshot"].includes(String(sandbox.state)) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await sandbox.refreshData();
  }
}

export async function startDesktop(providerId: string): Promise<Desktop> {
  const sandbox = await sandboxOf(providerId);
  await settle(sandbox, STOP_TIMEOUT_S * 2);
  const state = String(sandbox.state);
  if (state === "starting") await sandbox.waitUntilStarted(ARCHIVED_START_TIMEOUT_S);
  else if (state === "error" || state === "build_failed") {
    if (!sandbox.recoverable) throw new Error("The computer is broken and can't be recovered. Contact support to reset it.");
    await sandbox.recover(START_TIMEOUT_S);
  } else if (state !== "started") {
    await retryOnce(() => sandbox.start(state === "archived" ? ARCHIVED_START_TIMEOUT_S : START_TIMEOUT_S));
  }
  const status = await sandbox.computerUse.getStatus().catch(() => null);
  if (status?.status !== "active") await retryOnce(() => sandbox.computerUse.start());
  return wrap(sandbox);
}

export async function keepDesktopAlive(providerId: string) {
  await (await sandboxOf(providerId)).refreshActivity();
}

export async function attachDesktop(providerId: string): Promise<Desktop> {
  return wrap(await sandboxOf(providerId));
}

export async function stopDesktop(providerId: string) {
  const sandbox = await sandboxOf(providerId);
  if (sandbox.state === "stopped" || sandbox.state === "archived") return;
  await retryOnce(() => sandbox.stop(STOP_TIMEOUT_S));
}

export async function deleteDesktop(providerId: string) {
  try {
    const sandbox = await sandboxOf(providerId);
    await sandbox.delete(STOP_TIMEOUT_S);
  } catch (error) {
    if (!(error instanceof DaytonaNotFoundError)) throw error;
  }
}

export async function desktopState(providerId: string): Promise<string | undefined> {
  try {
    return (await sandboxOf(providerId)).state;
  } catch (error) {
    if (desktopGone(error)) return "gone";
    throw error;
  }
}

export async function liveUrl(providerId: string, viewOnly: boolean): Promise<{ url: string; token: string; expiresAt: number }> {
  const sandbox = await sandboxOf(providerId);
  const signed = await sandbox.getSignedPreviewUrl(NOVNC_PORT, LIVE_URL_SECONDS);
  const page = new URL("vnc.html", signed.url.endsWith("/") ? signed.url : `${signed.url}/`);
  page.searchParams.set("autoconnect", "true");
  page.searchParams.set("resize", "scale");
  page.searchParams.set("reconnect", "true");
  page.searchParams.set("show_dot", "true");
  if (viewOnly) page.searchParams.set("view_only", "true");
  return { url: page.toString(), token: signed.token, expiresAt: Date.now() + LIVE_URL_SECONDS * 1000 };
}

export async function expireLiveUrl(providerId: string, token: string) {
  const sandbox = await sandboxOf(providerId);
  await sandbox.expireSignedPreviewUrl(NOVNC_PORT, token);
}

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

function wrap(sandbox: Sandbox): Desktop {
  const cu = sandbox.computerUse;
  return {
    id: sandbox.id,
    async screenshot() {
      const shot = await retryOnce(() => cu.screenshot.takeCompressed({ format: "jpeg", quality: 70, showCursor: true }));
      if (!shot.screenshot) throw new Error("The computer returned an empty screenshot.");
      return { jpegBase64: shot.screenshot, width: 1024, height: 768 };
    },
    async elements(limit = 150) {
      // Only the app in front: the whole desktop's tree breaks on a spreadsheet, whose grid reports
      // 2^31 children. Deep first, then shallower if a huge control still trips it; never a stall.
      const work = async () => {
        const front = await sandbox.process.executeCommand("DISPLAY=:0 xdotool getactivewindow getwindowpid 2>/dev/null", undefined, undefined, 5);
        const pid = Number(front.result?.trim());
        for (const maxDepth of [14, 8]) {
          try {
            const tree = await cu.accessibility.getTree(pid > 0 ? { scope: "pid", pid, maxDepth } : { scope: "all", maxDepth: 6 });
            return flattenElements(tree.root as RawNode | undefined, limit);
          } catch {
          }
        }
        return [];
      };
      return Promise.race([work(), new Promise<ScreenElement[]>((resolve) => setTimeout(() => resolve([]), 8_000))]);
    },
    // Actions are never retried: after a timeout the click or keystroke may already have happened.
    async move(x, y) { await cu.mouse.move(x, y); },
    async click(x, y, options = {}) { await cu.mouse.click(x, y, options.button ?? "left", options.double ?? false); },
    async drag(fromX, fromY, toX, toY) { await cu.mouse.drag(fromX, fromY, toX, toY); },
    async scroll(x, y, direction, amount = 3) { await cu.mouse.scroll(x, y, direction, amount); },
    async type(text, delayMs = 0) { await cu.keyboard.type(text, delayMs || undefined); },
    async press(key, modifiers) { await cu.keyboard.press(key, modifiers); },
    async hotkey(keys) { await cu.keyboard.hotkey(keys); },
    async exec(command, timeoutSeconds = 120) {
      const session = String.raw`export DISPLAY=:0; export DBUS_SESSION_BUS_ADDRESS="$(tr '\0' '\n' < /proc/$(pgrep -f xfce4-session | head -1)/environ 2>/dev/null | sed -n 's/^DBUS_SESSION_BUS_ADDRESS=//p')";`;
      const result = await sandbox.process.executeCommand(`${session} ${command}`, "/home/daytona", undefined, timeoutSeconds);
      const output = result.result ?? "";
      return { code: result.exitCode, output: output.length > OUTPUT_CHARS ? `…${output.slice(-OUTPUT_CHARS)}` : output };
    },
    async readFile(path) {
      return new Uint8Array(await sandbox.fs.downloadFile(path, 60));
    },
    async caption(text) {
      const command = text === null ? "rm -f /tmp/mates-caption" : `echo ${b64(text.slice(0, 120))} | base64 -d > /tmp/mates-caption`;
      await sandbox.process.executeCommand(command, undefined, undefined, 10).catch(() => undefined);
    },
    async startRecording(label) {
      try { return (await cu.recording.start(label.slice(0, 60))).id; } catch { return null; }
    },
    async stopRecording(id) {
      try { return (await cu.recording.stop(id)).filePath; } catch { return null; }
    },
  };
}
