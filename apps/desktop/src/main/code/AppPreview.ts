import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import * as Electron from "electron";
import type { Browser, Page } from "playwright-core";
import { WebSocketServer } from "ws";
import { mainWindow } from "../window/DesktopWindow.ts";
import { fitPip, mustFloat, PIP, slotBounds, type PreviewPlace } from "./AppPreview.logic.ts";
import { createCdpRelayConnection, type CdpRelayConnection } from "./CdpRelay.ts";

/**
 * A project's running app, in the chat's side panel (docs/desktop/coding.md, PR 4b; T3 Code's
 * built-in browser, docs/user/browser.md). The page is a view the panel places over its slot, as
 * T3 Code's BrowserSurfaceSlot does; it can float in an always-on-top picture-in-picture window and
 * come back. The mate looks at and acts on this same page, so you watch what it does: Playwright
 * connects through the page's own debugger (CdpRelay.ts) on a loopback socket only it knows, and
 * answers the way the cloud preview's browser does (apps/api/src/preview-browser.ts).
 *
 * Unlike T3 Code's picture-in-picture, which mirrors frames, ours moves the live page into the
 * window, so you can use it there too.
 */

/** A browser command from the API, already checked there (code-previews.ts `browserCommand`). */
export type PreviewCommand = { path?: string; action?: "click" | "type" | "press" | "select" | "hover" | "scroll"; ref?: string; text?: string; key?: string; values?: string[]; deltaY?: number; screenshot?: boolean };
export type PreviewAnswer = { url: string; title: string; snapshot: string; errors: string[]; screenshot: string | null } | { error: string };
export type PreviewAction = "back" | "forward" | "reload" | "stop" | "external";

const PARTITION = "mates-app-preview";
/** What a page can say back is capped, so a huge page can't flood the mate (T3 Code caps near 20 KB). */
const SNAPSHOT_CHARS = 20_000;

type Preview = {
  projectId: string;
  name: string;
  url: string;
  view: Electron.WebContentsView;
  /** The window the view sits in: the app's own, or the picture-in-picture one. */
  parent: Electron.BrowserWindow | null;
  place: PreviewPlace;
  pip: Electron.BrowserWindow | null;
  /** The page's shape in the panel, for picture-in-picture to keep. */
  aspect: number;
  driver: Promise<{ browser: Browser; page: Page }> | null;
  errors: string[];
  queue: Promise<unknown>;
};
const previews = new Map<string, Preview>();
/** Stops a project's app with the code host (CodeHost.ts sets it). */
let stopApp: (projectId: string) => void = () => {};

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

/** Tells the app's page what the preview shows, for the panel's toolbar. */
function sendState(preview: Preview, error?: string) {
  const window = mainWindow();
  const contents = preview.view.webContents;
  if (!window || contents.isDestroyed()) return;
  window.webContents.send("mates:app-preview-state", {
    projectId: preview.projectId,
    url: contents.getURL() || preview.url,
    title: contents.getTitle(),
    loading: contents.isLoading(),
    canGoBack: contents.navigationHistory.canGoBack(),
    canGoForward: contents.navigationHistory.canGoForward(),
    pip: preview.place === "pip",
    ...(error ? { error } : {}),
  });
}

function createView(preview: Omit<Preview, "view">): Electron.WebContentsView {
  // Not throttled in the background: the mate drives it while you look elsewhere.
  const view = new Electron.WebContentsView({ webPreferences: { session: session(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const contents = view.webContents;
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
    const live = previews.get(preview.projectId);
    if (live && details.level === "error") live.errors = [...live.errors, details.message.slice(0, 300)].slice(-10);
  });
  const update = () => {
    const live = previews.get(preview.projectId);
    if (live) sendState(live);
  };
  contents.on("did-start-loading", update);
  contents.on("did-stop-loading", update);
  contents.on("did-navigate", update);
  contents.on("did-navigate-in-page", update);
  contents.on("page-title-updated", update);
  contents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
    const live = previews.get(preview.projectId);
    if (live && isMainFrame && code !== -3) sendState(live, description || "The app didn’t load.");
  });
  void contents.loadURL(preview.url);
  return view;
}

/** Moves the page into a window, at these bounds. */
function attach(preview: Preview, window: Electron.BrowserWindow, bounds: Electron.Rectangle) {
  if (preview.parent !== window) {
    if (preview.parent && !preview.parent.isDestroyed()) preview.parent.contentView.removeChildView(preview.view);
    window.contentView.addChildView(preview.view);
    preview.parent = window;
  }
  preview.view.setBounds(bounds);
}

/** Puts the page back in the app's window, out of sight until the panel places it. */
function park(preview: Preview) {
  const window = mainWindow();
  if (window) attach(preview, window, preview.view.getBounds());
  preview.view.setVisible(false);
  preview.place = "hidden";
}

/** Floats the page in an always-on-top window (T3 Code's picture-in-picture), quietly unless you asked. */
function float(preview: Preview, show: "focus" | "quiet") {
  if (preview.pip && !preview.pip.isDestroyed()) {
    if (show === "focus") preview.pip.show();
    return;
  }
  const [width, height] = fitPip([PIP.width, PIP.height], preview.aspect);
  const pip = new Electron.BrowserWindow({
    width,
    height,
    minWidth: PIP.minWidth,
    minHeight: PIP.minHeight,
    title: `${preview.name} · Mates`,
    show: false,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    fullscreenable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    backgroundColor: "#111111",
    ...(process.platform === "darwin" ? { type: "panel" as const } : {}),
  });
  pip.setAspectRatio(preview.aspect);
  const fill = () => {
    const [contentWidth, contentHeight] = pip.getContentSize();
    preview.view.setBounds({ x: 0, y: 0, width: contentWidth ?? width, height: contentHeight ?? height });
  };
  pip.on("resize", fill);
  pip.once("closed", () => {
    if (preview.pip !== pip) return;
    preview.pip = null;
    preview.parent = null;
    // Closing the float keeps the app running, out of sight; the panel or the mate brings it back.
    if (previews.get(preview.projectId) === preview && !preview.view.webContents.isDestroyed()) {
      park(preview);
      sendState(preview);
    }
  });
  preview.pip = pip;
  attach(preview, pip, { x: 0, y: 0, width, height });
  fill();
  preview.view.setVisible(true);
  preview.place = "pip";
  if (show === "focus") pip.show();
  else pip.showInactive();
  sendState(preview);
}

/** Back from picture-in-picture into the app's window, for the panel to place. */
function dock(preview: Preview) {
  const pip = preview.pip;
  preview.pip = null;
  park(preview);
  if (pip && !pip.isDestroyed()) pip.destroy();
  sendState(preview);
}

/** Playwright on the page, through a relay on a loopback port with a secret path. */
async function connect(contents: Electron.WebContents): Promise<{ browser: Browser; page: Page }> {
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
  const window = mainWindow();
  // On screen before acting, or a click waits for frames that never come.
  if (mustFloat(preview.place, window && { visible: window.isVisible(), minimized: window.isMinimized() })) float(preview, "quiet");
  const contents = preview.view.webContents;
  preview.driver ??= connect(contents);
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
  // Electron's own capture: Playwright's waits for a painted frame (T3 Code captures natively too).
  const shot = command.screenshot ? (await contents.capturePage()).resize({ width: 1280 }).toPNG().toString("base64") : null;
  const errors = preview.errors;
  preview.errors = [];
  return { url: page.url(), title: await page.title(), snapshot: snapshot.length > SNAPSHOT_CHARS ? `${snapshot.slice(0, SNAPSHOT_CHARS)}\n…` : snapshot, errors, screenshot: shot };
}

function close(preview: Preview) {
  previews.delete(preview.projectId);
  const driver = preview.driver;
  preview.driver = null;
  void driver?.then(({ browser }) => browser.close()).catch(() => undefined);
  if (preview.parent && !preview.parent.isDestroyed()) preview.parent.contentView.removeChildView(preview.view);
  if (preview.pip && !preview.pip.isDestroyed()) preview.pip.destroy();
  if (!preview.view.webContents.isDestroyed()) preview.view.webContents.close();
  mainWindow()?.webContents.send("mates:app-preview-closed", preview.projectId);
}

/** Tells the app's page to show the preview in its panel; with no app window, it floats instead. */
function show(preview: Preview) {
  const window = mainWindow();
  if (!window) return float(preview, "quiet");
  window.webContents.send("mates:app-preview-open", { projectId: preview.projectId, name: preview.name, url: preview.url });
}

const previewOf = (projectId: unknown) => (typeof projectId === "string" ? previews.get(projectId) : undefined);

export const appPreviews = {
  /** Opens the app in the side panel (T3 Code's autoOpenPreview), or shows the one already open. */
  open(projectId: string, name: string, url: string) {
    const existing = previews.get(projectId);
    if (existing && existing.url !== url) close(existing);
    let preview = previews.get(projectId);
    if (!preview) {
      const base = { projectId, name, url, parent: null, place: "hidden" as PreviewPlace, pip: null, aspect: 16 / 10, driver: null, errors: [], queue: Promise.resolve() };
      preview = { ...base, view: createView(base) };
      previews.set(projectId, preview);
      park(preview);
    }
    show(preview);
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
    if (preview) close(preview);
  },

  /** A link to a running app (the mate gives its address in chat) opens its panel, not a browser. */
  openLink(url: string) {
    for (const preview of previews.values())
      if (sameOrigin(url, preview.url)) {
        if (url !== preview.url) void preview.view.webContents.loadURL(url);
        show(preview);
        return true;
      }
    return false;
  },

  /** How the code host stops a project's app, for the panel's Stop button. */
  onStop(stop: (projectId: string) => void) {
    stopApp = stop;
  },
};

/** The panel's side: it places the page, docks or floats it, and drives its toolbar. */
export function installAppPreviewPanel(isApp: (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => boolean) {
  Electron.ipcMain.on("mates:app-preview-place", (event, projectId: unknown, raw: unknown, visible: unknown) => {
    const preview = previewOf(projectId);
    const window = mainWindow();
    if (!isApp(event) || !preview || !window || preview.place === "pip") return;
    const bounds = slotBounds(raw);
    attach(preview, window, bounds);
    const shown = visible === true && bounds.width > 0 && bounds.height > 0;
    preview.view.setVisible(shown);
    preview.place = shown ? "panel" : "hidden";
    if (shown) preview.aspect = Math.max(0.3, Math.min(4, bounds.width / bounds.height));
  });
  // The panel opened: the page comes back from picture-in-picture to sit in it.
  Electron.ipcMain.on("mates:app-preview-dock", (event, projectId: unknown) => {
    const preview = previewOf(projectId);
    if (isApp(event) && preview) dock(preview);
  });
  // The picture-in-picture button, or the panel closing (T3 Code floats the panel's tab when it closes).
  Electron.ipcMain.on("mates:app-preview-float", (event, projectId: unknown) => {
    const preview = previewOf(projectId);
    if (isApp(event) && preview) float(preview, "focus");
  });
  Electron.ipcMain.on("mates:app-preview-leave", (event, projectId: unknown) => {
    const preview = previewOf(projectId);
    if (isApp(event) && preview?.place === "panel") float(preview, "quiet");
  });
  Electron.ipcMain.on("mates:app-preview-action", (event, projectId: unknown, action: unknown) => {
    const preview = previewOf(projectId);
    const contents = preview?.view.webContents;
    if (!isApp(event) || !preview || !contents || contents.isDestroyed()) return;
    if (action === "back" && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
    else if (action === "forward" && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
    else if (action === "reload") contents.reload();
    else if (action === "stop") contents.stop();
    // Your own browser can open it too: it's on this computer.
    else if (action === "external") void Electron.shell.openExternal(contents.getURL() || preview.url);
  });
  Electron.ipcMain.on("mates:app-preview-stop", (event, projectId: unknown) => {
    const preview = previewOf(projectId);
    if (!isApp(event) || !preview) return;
    close(preview);
    stopApp(preview.projectId);
  });
}
