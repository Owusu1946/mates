import * as Electron from "electron";
import { glowPage, type GlowState } from "./ScreenGlow.logic.ts";


const FLASH_MS = 950;
const FADE_MS = 360;

export type ScreenGlow = { set: (state: GlowState, window: Electron.BrowserWindow | null, tint: string, name: string) => void; captured: () => void };

export function createScreenGlow(): ScreenGlow {
  let overlay: Electron.BrowserWindow | null = null;
  let page = "";
  let last: { window: Electron.BrowserWindow | null; tint: string; name: string } = { window: null, tint: "#0a84ff", name: "" };
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let flashUntil = 0;
  let state: GlowState = "off";

  const make = () => {
    const created = new Electron.BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      focusable: false,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    created.setIgnoreMouseEvents(true);
    created.setContentProtection(true);
    created.setAlwaysOnTop(true, "screen-saver");
    if (process.platform === "darwin") created.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    return created;
  };

  const show = async (state: GlowState) => {
    const display = last.window && !last.window.isDestroyed() ? Electron.screen.getDisplayMatching(last.window.getBounds()) : Electron.screen.getPrimaryDisplay();
    if (!overlay || overlay.isDestroyed()) overlay = make();
    overlay.setBounds(display.bounds);
    const html = glowPage(last.tint, last.name, process.platform === "darwin" ? 10 : 0);
    if (html !== page) {
      page = html;
      await overlay.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    }
    overlay.showInactive();
    await overlay.webContents.executeJavaScript(`document.documentElement.dataset.state=${JSON.stringify(state)}`).catch(() => undefined);
  };

  const hideSoon = (after: number) => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!overlay || overlay.isDestroyed()) return;
      void overlay.webContents.executeJavaScript(`document.documentElement.dataset.state="off"`).catch(() => undefined);
      hideTimer = setTimeout(() => overlay?.hide(), FADE_MS);
    }, after);
  };

  return {
    set(next, window, tint, name) {
      last = { window, tint, name };
      state = next;
      if (next === "off") {
        hideSoon(Math.max(0, flashUntil - Date.now()));
        return;
      }
      clearTimeout(hideTimer);
      void show(next);
    },
    captured() {
      flashUntil = Date.now() + FLASH_MS;
      clearTimeout(hideTimer);
      void show("captured").then(() => {
        if (state === "off") return hideSoon(FLASH_MS);
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => void show(state), FLASH_MS);
      });
    },
  };
}
