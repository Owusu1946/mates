import * as Electron from "electron";
import { PAGE_PARTITION, pageAction, pageBounds, pageUrl } from "./DesktopPageView.logic.ts";


const views = new Map<number, Electron.WebContentsView>();

let pageSession: Electron.Session | null = null;
export function pagesSession(): Electron.Session {
  if (pageSession) return pageSession;
  pageSession = Electron.session.fromPartition(PAGE_PARTITION);
  pageSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  pageSession.setPermissionCheckHandler(() => false);
  pageSession.on("will-download", (event) => event.preventDefault());
  return pageSession;
}

export const isPageContents = (contents: Electron.WebContents) => pageSession !== null && contents.session === pageSession;

function sendState(window: Electron.BrowserWindow, view: Electron.WebContentsView, error?: string) {
  if (window.isDestroyed()) return;
  const contents = view.webContents;
  window.webContents.send("mates:page-state", {
    url: contents.getURL(),
    title: contents.getTitle(),
    loading: contents.isLoading(),
    canGoBack: contents.navigationHistory.canGoBack(),
    canGoForward: contents.navigationHistory.canGoForward(),
    ...(error ? { error } : {}),
  });
}

function viewFor(window: Electron.BrowserWindow): Electron.WebContentsView {
  const existing = views.get(window.id);
  if (existing) return existing;
  const view = new Electron.WebContentsView({ webPreferences: { session: pagesSession(), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  view.setVisible(false);
  window.contentView.addChildView(view);
  views.set(window.id, view);
  const contents = view.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    const page = pageUrl(url);
    if (page) void contents.loadURL(page);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (!pageUrl(url)) event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
  const update = () => sendState(window, view);
  contents.on("did-start-loading", update);
  contents.on("did-stop-loading", update);
  contents.on("did-navigate", update);
  contents.on("did-navigate-in-page", update);
  contents.on("page-title-updated", update);
  contents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) sendState(window, view, description || "This page couldn’t load.");
  });
  window.once("closed", () => close(window.id));
  return view;
}

function close(windowId: number) {
  const view = views.get(windowId);
  if (!view) return;
  views.delete(windowId);
  const window = Electron.BrowserWindow.fromId(windowId);
  if (window && !window.isDestroyed()) window.contentView.removeChildView(view);
  view.webContents.close();
}

const windowOf = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => Electron.BrowserWindow.fromWebContents(event.sender);

export function installPageView() {
  Electron.ipcMain.on("mates:page-open", (event, raw: unknown) => {
    const window = windowOf(event);
    const url = pageUrl(raw);
    if (!window || !url) return;
    void viewFor(window).webContents.loadURL(url);
  });
  Electron.ipcMain.on("mates:page-bounds", (event, raw: unknown, visible: unknown) => {
    const window = windowOf(event);
    const view = window && views.get(window.id);
    if (!view) return;
    const bounds = pageBounds(raw);
    view.setBounds(bounds);
    view.setVisible(visible === true && bounds.width > 0 && bounds.height > 0);
  });
  Electron.ipcMain.on("mates:page-action", (event, raw: unknown) => {
    const window = windowOf(event);
    const contents = window && views.get(window.id)?.webContents;
    const action = pageAction(raw);
    if (!contents || !action) return;
    if (action === "back" && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
    if (action === "forward" && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
    if (action === "reload") contents.reload();
    if (action === "stop") contents.stop();
  });
  Electron.ipcMain.on("mates:page-external", (event) => {
    const window = windowOf(event);
    const page = window && pageUrl(views.get(window.id)?.webContents.getURL());
    if (page) void Electron.shell.openExternal(page);
  });
  Electron.ipcMain.on("mates:page-close", (event) => {
    const window = windowOf(event);
    if (window) close(window.id);
  });
}
