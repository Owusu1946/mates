import * as Electron from "electron";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { installTextContextMenu } from "./DesktopApplicationMenu.ts";
import { WINDOW_COLOURS, parseColorScheme, titleBarOverlay, visibleBounds, windowOptions, type Appearance } from "./DesktopWindow.logic.ts";

type SavedWindowState = { bounds: Electron.Rectangle; maximized: boolean };

export type WindowSources = {
  preload: string;
  url: string;
  icon?: string;
};

const mainWindows = new Set<Electron.BrowserWindow>();

/** The app's window, for what lives inside it, such as a project's app preview (code/AppPreview.ts). */
export const mainWindow = () => [...mainWindows].find((window) => !window.isDestroyed()) ?? null;

const stateFile = () => NodePath.join(Electron.app.getPath("userData"), "window-state.json");
const appearance = (): Appearance => (Electron.nativeTheme.shouldUseDarkColors ? "dark" : "light");

function readSavedState(): { bounds: Electron.Rectangle | null; maximized: boolean } {
  try {
    const saved = JSON.parse(NodeFS.readFileSync(stateFile(), "utf8")) as SavedWindowState;
    const bounds = visibleBounds(saved.bounds, Electron.screen.getAllDisplays().map((display) => display.workArea));
    return { bounds, maximized: bounds !== null && saved.maximized === true };
  } catch {
    return { bounds: null, maximized: false };
  }
}

function saveStateOnClose(window: Electron.BrowserWindow) {
  window.on("close", () => {
    const state: SavedWindowState = { bounds: window.getNormalBounds(), maximized: window.isMaximized() };
    try {
      NodeFS.writeFileSync(stateFile(), JSON.stringify(state));
    } catch {
    }
  });
}

export function createMainWindow(sources: WindowSources): Electron.BrowserWindow {
  const saved = readSavedState();
  const window = new Electron.BrowserWindow(
    windowOptions({ platform: process.platform, appearance: appearance(), preload: sources.preload, bounds: saved.bounds ?? undefined, icon: sources.icon }),
  );
  window.once("ready-to-show", () => {
    if (saved.maximized) window.maximize();
    window.show();
    window.webContents.setBackgroundThrottling(true);
  });
  saveStateOnClose(window);
  mainWindows.add(window);
  window.on("closed", () => mainWindows.delete(window));
  installTextContextMenu(window.webContents);
  const sendFullScreen = () => window.webContents.send("mates:full-screen", window.isFullScreen());
  window.on("enter-full-screen", sendFullScreen);
  window.on("leave-full-screen", sendFullScreen);
  window.webContents.on("did-finish-load", sendFullScreen);
  void window.loadURL(sources.url);
  return window;
}

export function followAppearance() {
  Electron.ipcMain.on("mates:color-scheme", (_event, value: unknown) => {
    const scheme = parseColorScheme(value);
    if (scheme && Electron.nativeTheme.themeSource !== scheme) Electron.nativeTheme.themeSource = scheme;
  });
  Electron.nativeTheme.on("updated", () => {
    const now = appearance();
    for (const window of mainWindows) {
      if (window.isDestroyed()) continue;
      if (process.platform === "win32") window.setTitleBarOverlay(titleBarOverlay(now));
      window.setBackgroundColor(WINDOW_COLOURS[now].background);
    }
  });
}
