import * as Electron from "electron";

export const APP_ID = "app.askorin.mates.desktop";

export function applyAppIdentity() {
  if (process.platform !== "win32") return;
  Electron.app.setAppUserModelId(Electron.app.isPackaged ? APP_ID : process.execPath);
}
