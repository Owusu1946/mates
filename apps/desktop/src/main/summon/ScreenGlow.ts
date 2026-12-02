import * as Electron from "electron";
import { glowPage, type GlowState } from "./ScreenGlow.logic.ts";

/**
 * The glow along your screen's edges while a mate can see it (ScreenGlow.logic.ts): one see-through
 * window over the display the bar is on, made once and kept, that never takes a click or focus and
 * is left out of every capture, so it shows you the mate is looking without being in what it sees.
 */

/** The capture's flash runs this long before the glow lets go. */
const FLASH_MS = 950;
/** Long enough for the fade to finish before the window hides. */
const FADE_MS = 360;

export type ScreenGlow = { set: (state: GlowState, window: Electron.BrowserWindow | null, tint: string, name: string) => void; captured: () => void };

export function createScreenGlow(): ScreenGlow {
  let overlay: Electron.BrowserWindow | null = null;
  let page = "";
  let last: { window: Electron.BrowserWindow | null; tint: string; name: string } = { window: null, tint: "#0a84ff", name: "" };
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let flashUntil = 0;
  // What the glow returns to after a capture's flash.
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
    // Never in a screenshot: the mate sees your screen, not this.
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
        // A capture's flash finishes before the glow lets go.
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
        // Still watching: the glow goes back to it rather than away.
        if (state === "off") return hideSoon(FLASH_MS);
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => void show(state), FLASH_MS);
      });
    },
  };
}
