import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import * as Electron from "electron";
import type { Browser, Page } from "playwright-core";
import { WebSocketServer } from "ws";
import { createCdpRelayConnection, type CdpRelayConnection } from "./CdpRelay.ts";

/**
 * A project's running app, open in a Mates window (docs/desktop/coding.md, PR 4b; T3 Code's desktop
 * preview). The mate looks at and acts on this same page, so you watch what it does: Playwright
 * connects through the page's own debugger (CdpRelay.ts) on a loopback socket only it knows, and
 * answers the way the cloud preview's browser does (apps/api/src/preview-browser.ts).
 */

/** A browser command from the API, already checked there (code-previews.ts `browserCommand`). */
export type PreviewCommand = { path?: string; action?: "click" | "type" | "press" | "select" | "hover" | "scroll"; ref?: string; text?: string; key?: string; values?: string[]; deltaY?: number; screenshot?: boolean };
export type PreviewAnswer = { url: string; title: string; snapshot: string; errors: string[]; screenshot: string | null } | { error: string };

const PARTITION = "mates-app-preview";
/** What a page can say back is capped, so a huge page can't flood the mate (T3 Code caps near 20 KB). */
const SNAPSHOT_CHARS = 20_000;

type Preview = { name: string; url: string; window: Electron.BrowserWindow | null; driver: Promise<{ browser: Browser; page: Page }> | null; errors: string[]; queue: Promise<unknown> };
const previews = new Map<string, Preview>();

let previewSession: Electron.Session | null = null;
function session() {
  if (previewSession) return previewSession;
  // Its own session: the app's cookies and storage never mix with Mates' own (T3 Code: never write to your live data).
  previewSession = Electron.session.fromPartition(PARTITION);
  previewSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  previewSession.setPermissionCheckHandler(() => false);
  previewSession.on("will-download", (event) => event.preventDefault());
  return previewSession;
}

/** Whether these contents are a preview's, which keep their own navigation rules (not the app's). */
export const isPreviewContents = (contents: Electron.WebContents) => previewSession !== null && contents.session === previewSession;

const sameOrigin = (url: string, base: string) => {
  try {
    return new URL(url).origin === new URL(base).origin;
  } catch {
    return false;
  }
};

function windowFor(preview: Preview, show: "focus" | "quiet") {
  if (preview.window && !preview.window.isDestroyed()) {
    if (show === "focus") preview.window.show(), preview.window.focus();
    return preview.window;
  }
  const window = new Electron.BrowserWindow({
    width: 1280,
    height: 860,
    title: `${preview.name} · Mates`,
    show: false,
    autoHideMenuBar: true,
    // Not throttled in the background: the mate drives it while you look elsewhere.
    webPreferences: { session: session(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const contents = window.webContents;
  // The app's own pages stay here; anything else opens in your browser, https only.
  contents.on("will-navigate", (event, url) => {
    if (sameOrigin(url, preview.url)) return;
    event.preventDefault();
    if (url.startsWith("https:")) void Electron.shell.openExternal(url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (sameOrigin(url, preview.url)) void contents.loadURL(url);
    else if (url.startsWith("https:")) void Electron.shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("console-message", (details) => {
    if (details.level === "error") preview.errors = [...preview.errors, details.message.slice(0, 300)].slice(-10);
  });
  window.once("closed", () => {
    if (preview.window === window) preview.window = null;
    const driver = preview.driver;
    preview.driver = null;
    void driver?.then(({ browser }) => browser.close()).catch(() => undefined);
  });
  void contents.loadURL(preview.url);
  window.once("ready-to-show", () => (show === "focus" ? window.show() : window.showInactive()));
  preview.window = window;
  return window;
}

/** Playwright on the window's page, through a relay on a loopback port with a secret path. */
async function connect(window: Electron.BrowserWindow): Promise<{ browser: Browser; page: Page }> {
  const contents = window.webContents;
  const debug = contents.debugger;
  if (!debug.isAttached()) debug.attach("1.3");
  const token = randomBytes(24).toString("hex");
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0, path: `/devtools/browser/${token}`, maxPayload: 64 * 1024 * 1024 });
  await new Promise<void>((resolve, reject) => server.once("listening", resolve).once("error", reject));
  let relay: CdpRelayConnection | null = null;
  const onMessage = (_event: Electron.Event, method: string, params: unknown, sessionId: string) => relay?.event(method, params, sessionId || undefined);
  debug.on("message", onMessage);
  server.on("connection", (socket) => {
    // One connection: ours.
    if (relay) return socket.close();
    relay = createCdpRelayConnection(
      {
        send: (method, params, sessionId) => debug.sendCommand(method, params, sessionId),
        targetId: async () => ((await debug.sendCommand("Target.getTargetInfo")) as { targetInfo: { targetId: string } }).targetInfo.targetId,
        url: () => contents.getURL(),
        title: () => contents.getTitle(),
        userAgent: () => contents.getUserAgent(),
      },
      (message) => socket.send(message),
      () => socket.close(),
    );
    socket.on("message", (data) => relay?.receive(String(data)));
  });
  const { chromium } = await import("playwright-core");
  const browser = await chromium.connectOverCDP(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/devtools/browser/${token}`);
  browser.on("disconnected", () => {
    debug.off("message", onMessage);
    server.close();
    if (!contents.isDestroyed() && debug.isAttached()) debug.detach();
  });
  const page = browser.contexts()[0]?.pages()[0];
  if (!page) throw new Error("The preview's page isn't ready yet. Try again in a moment.");
  return { browser, page };
}

async function act(preview: Preview, command: PreviewCommand): Promise<PreviewAnswer> {
  const window = windowFor(preview, "quiet");
  preview.driver ??= connect(window);
  const { page } = await preview.driver.catch((error: unknown) => {
    preview.driver = null;
    throw error;
  });
  if (command.path !== undefined) await page.goto(new URL(command.path, preview.url).toString(), { waitUntil: "load", timeout: 30_000 });
  else if (page.url() === "about:blank") await page.waitForLoadState("load", { timeout: 30_000 });
  if (command.action) {
    if (!command.ref) return { error: "Say which element: a ref like e12 from the last snapshot." };
    const target = page.locator(`aria-ref=${command.ref}`);
    const options = { timeout: 15_000 };
    if (command.action === "click") await target.click(options);
    else if (command.action === "type") await target.fill(command.text ?? "", options);
    else if (command.action === "press") await target.press(command.key ?? "Enter", options);
    else if (command.action === "select") await target.selectOption(command.values ?? [], options);
    else if (command.action === "hover") await target.hover(options);
    else if (command.action === "scroll") await target.evaluate((element, deltaY) => element.scrollBy(0, deltaY), command.deltaY ?? 600);
    await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => undefined);
  }
  const snapshot = await page.ariaSnapshot({ mode: "ai" });
  // Electron's own capture: Playwright's waits for a painted frame, which a hidden or minimized
  // window never gives (T3 Code captures natively for the same reason).
  const shot = command.screenshot ? (await window.webContents.capturePage()).resize({ width: 1280 }).toPNG().toString("base64") : null;
  const errors = preview.errors;
  preview.errors = [];
  return { url: page.url(), title: await page.title(), snapshot: snapshot.length > SNAPSHOT_CHARS ? `${snapshot.slice(0, SNAPSHOT_CHARS)}\n…` : snapshot, errors, screenshot: shot };
}

export const appPreviews = {
  /** Opens the app in its window, quietly when the mate started it (T3 Code's autoOpenPreview). */
  open(projectId: string, name: string, url: string, show: "focus" | "quiet" = "quiet") {
    const existing = previews.get(projectId);
    const preview: Preview = existing?.url === url ? existing : { name, url, window: null, driver: null, errors: [], queue: Promise.resolve() };
    if (existing && existing !== preview) appPreviews.close(projectId);
    previews.set(projectId, preview);
    windowFor(preview, show);
  },

  /** One command at a time per page: two at once would race on it. */
  browse(projectId: string, command: PreviewCommand): Promise<PreviewAnswer> {
    const preview = previews.get(projectId);
    if (!preview) return Promise.resolve({ error: "The app isn’t open on this computer. Start it first." });
    const answer = preview.queue.then(() => act(preview, command)).catch((error: unknown) => ({ error: (error instanceof Error ? error.message : String(error)).split("\n")[0]!.slice(0, 300) }));
    preview.queue = answer;
    return answer;
  },

  close(projectId: string) {
    const preview = previews.get(projectId);
    previews.delete(projectId);
    if (preview?.window && !preview.window.isDestroyed()) preview.window.close();
  },

  /** A link to a running app (the mate gives its address in chat) opens its window, not a browser. */
  openLink(url: string) {
    for (const preview of previews.values())
      if (sameOrigin(url, preview.url)) {
        const window = windowFor(preview, "focus");
        if (url !== preview.url && !window.webContents.isLoading()) void window.webContents.loadURL(url);
        return true;
      }
    return false;
  },
};
