import * as Electron from "electron";
import { pageBounds } from "./DesktopPageView.logic.ts";
import { COMPUTER_PARTITION, liveViewUrl, notReady, retryDelay, sameSite } from "./DesktopComputerView.logic.ts";

/**
 * Your computer's screen beside the chat, live: the API's noVNC link in a WebContentsView laid over
 * the Computer panel. Sandboxed in its own session, with no preload, no permissions, no downloads
 * and no new windows, and kept to the link's own site. While you have the mouse, your clicks and
 * keys go straight to the desktop through it; a view-only link shows the screen and nothing more.
 */

type Entry = { view: Electron.WebContentsView; url: string | null; attempts: number; retry?: ReturnType<typeof setTimeout> };
const views = new Map<number, Entry>();

/** Loads the view's link, from scratch: a new link starts its retries over. */
function load(entry: Entry) {
  clearTimeout(entry.retry);
  if (entry.url) void entry.view.webContents.loadURL(entry.url).catch(() => undefined);
}

/** The screen server wasn't ready: try the same link again shortly (the phone's watchdog does the same). */
function retry(entry: Entry) {
  const wait = retryDelay(entry.attempts);
  if (wait === null || entry.view.webContents.isDestroyed()) return;
  entry.attempts++;
  clearTimeout(entry.retry);
  entry.retry = setTimeout(() => load(entry), wait);
}

let computerSession: Electron.Session | null = null;
function liveSession(): Electron.Session {
  if (computerSession) return computerSession;
  computerSession = Electron.session.fromPartition(COMPUTER_PARTITION);
  computerSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  computerSession.setPermissionCheckHandler(() => false);
  computerSession.on("will-download", (event) => event.preventDefault());
  return computerSession;
}

/** Whether a webContents is the live view's (the app's link guards leave it to this module). */
export const isComputerContents = (contents: Electron.WebContents) => computerSession !== null && contents.session === computerSession;

function entryFor(window: Electron.BrowserWindow) {
  const existing = views.get(window.id);
  if (existing) return existing;
  const view = new Electron.WebContentsView({ webPreferences: { session: liveSession(), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  view.setVisible(false);
  view.setBackgroundColor("#00000000");
  window.contentView.addChildView(view);
  const entry: Entry = { view, url: null, attempts: 0 };
  views.set(window.id, entry);
  const contents = view.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    if (!sameSite(url, entry.url)) event.preventDefault();
  });
  contents.on("will-redirect", (event, url) => {
    if (!sameSite(url, entry.url)) event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => {
    // -3 is a navigation the page itself replaced: not a failure.
    if (isMainFrame && code !== -3) retry(entry);
  });
  contents.on("did-navigate", (_event, _url, status) => {
    if (notReady(status)) retry(entry);
    else entry.attempts = 0;
  });
  window.once("closed", () => close(window.id));
  return entry;
}

function close(windowId: number) {
  const entry = views.get(windowId);
  if (!entry) return;
  views.delete(windowId);
  clearTimeout(entry.retry);
  const window = Electron.BrowserWindow.fromId(windowId);
  if (window && !window.isDestroyed()) window.contentView.removeChildView(entry.view);
  entry.view.webContents.close();
}

/** The live view's messages from the app's windows: which link, where, and whether it shows. */
export function installComputerView() {
  Electron.ipcMain.on("mates:computer-view", (event, raw: unknown, rawBounds: unknown, visible: unknown) => {
    const window = Electron.BrowserWindow.fromWebContents(event.sender);
    if (!window) return;
    const url = liveViewUrl(raw);
    if (!url) return close(window.id);
    const entry = entryFor(window);
    // A new link (another stream, or control changing hands) reloads; the same one keeps streaming.
    if (entry.url !== url) {
      entry.url = url;
      entry.attempts = 0;
      load(entry);
    }
    const bounds = pageBounds(rawBounds);
    entry.view.setBounds(bounds);
    entry.view.setVisible(visible === true && bounds.width > 0 && bounds.height > 0);
  });
  Electron.ipcMain.on("mates:computer-view-close", (event) => {
    const window = Electron.BrowserWindow.fromWebContents(event.sender);
    if (window) close(window.id);
  });
}
