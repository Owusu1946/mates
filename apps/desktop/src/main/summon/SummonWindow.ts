import * as Electron from "electron";
import { parseHandoff, summonBounds, summonHeight, summonOptions, summonShortcuts, type Handoff, type SummonHandoff } from "./SummonWindow.logic.ts";

export type SummonSources = { preload: string; url: string };

export type Summon = {
  toggle: () => void;
  shortcut: string | null;
  setShortcut: (accelerator: string) => string | null;
};

export function installSummon(
  sources: SummonSources,
  { openInMates, intercept }: { openInMates: (handoff: SummonHandoff) => void;   intercept?: () => boolean },
): Summon {
  const window = new Electron.BrowserWindow(summonOptions(sources.preload));
  window.setContentProtection(true);
  if (process.platform === "darwin") {
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    window.setAlwaysOnTop(true, "pop-up-menu");
  }
  void window.loadURL(`${sources.url}/summon.html`);

  let height = summonHeight(undefined);
  const fromBar = (event: Electron.IpcMainEvent) => event.sender === window.webContents;

  const hide = () => {
    if (!window.isVisible()) return;
    window.hide();
    if (process.platform === "darwin" && !Electron.BrowserWindow.getAllWindows().some((other) => other !== window && other.isVisible())) Electron.app.hide();
  };

  const show = () => {
    const display = Electron.screen.getDisplayNearestPoint(Electron.screen.getCursorScreenPoint());
    window.setBounds(summonBounds(display.workArea, height));
    window.show();
    window.focus();
    window.webContents.send("mates:summon-shown");
  };

  window.on("blur", () => {
    if (!window.webContents.isDevToolsOpened()) hide();
  });

  Electron.ipcMain.on("mates:summon-resize", (event, measured: unknown) => {
    if (!fromBar(event)) return;
    height = summonHeight(measured);
    const bounds = window.getBounds();
    if (bounds.height !== height) window.setBounds({ ...bounds, height });
  });
  Electron.ipcMain.on("mates:summon-hide", (event) => {
    if (fromBar(event)) hide();
  });
  Electron.ipcMain.on("mates:summon-open", (event, value: unknown) => {
    const handoff = fromBar(event) ? parseHandoff(value) : null;
    if (!handoff) return;
    window.hide();
    openInMates(handoff);
  });

  const toggle = () => {
    if (!window.isVisible() && intercept?.()) return;
    if (window.isVisible()) hide();
    else show();
  };
  let shortcut = summonShortcuts(process.platform).find((accelerator) => Electron.globalShortcut.register(accelerator, toggle)) ?? null;
  Electron.app.on("will-quit", () => Electron.globalShortcut.unregisterAll());

  const setShortcut = (accelerator: string) => {
    if (accelerator === shortcut) return shortcut;
    if (!Electron.globalShortcut.register(accelerator, toggle)) return shortcut;
    if (shortcut) Electron.globalShortcut.unregister(shortcut);
    shortcut = accelerator;
    return shortcut;
  };

  return {
    toggle,
    get shortcut() {
      return shortcut;
    },
    setShortcut,
  };
}


export function installHandoffs(): { deliver: (window: Electron.BrowserWindow, handoff: Handoff) => void } {
  let pending: Handoff | null = null;
  Electron.ipcMain.handle("mates:take-handoff", () => {
    const handoff = pending;
    pending = null;
    return handoff;
  });
  return {
    deliver(window, handoff) {
      pending = handoff;
      if (!window.webContents.isLoading()) window.webContents.send("mates:handoff-ready");
    },
  };
}
