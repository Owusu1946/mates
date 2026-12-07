import * as Electron from "electron";
import { HIDDEN_ARG } from "./DesktopPrefs.logic.ts";

export type AppControls = {
  showMain: () => Electron.BrowserWindow;
};

export function startLifecycle({
  onReady,
  openWindow,
  quitOnClose = () => false,
  startHidden = () => false,
}: {
  onReady: (controls: AppControls) => void;
  openWindow: () => Electron.BrowserWindow;
  quitOnClose?: () => boolean;
  startHidden?: () => boolean;
}): boolean {
  if (!Electron.app.requestSingleInstanceLock()) {
    Electron.app.quit();
    return false;
  }

  let mainWindow: Electron.BrowserWindow | null = null;
  const open = () => {
    const window = openWindow();
    window.on("closed", () => {
      if (mainWindow === window) mainWindow = null;
      // A Mac keeps apps open without windows, as people expect there.
      if (quitOnClose() && process.platform !== "darwin") Electron.app.quit();
    });
    mainWindow = window;
    return window;
  };
  const showMain = () => {
    if (!mainWindow) return open();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return mainWindow;
  };

  Electron.app.on("second-instance", (_event, argv) => {
    if (!argv.includes(HIDDEN_ARG)) showMain();
  });
  Electron.app.on("activate", () => {
    if (!mainWindow) open();
  });
  Electron.app.on("window-all-closed", () => {
    if (process.platform !== "darwin") Electron.app.quit();
  });

  void Electron.app.whenReady().then(() => {
    onReady({ showMain });
    if (!startHidden()) open();
  });
  return true;
}
