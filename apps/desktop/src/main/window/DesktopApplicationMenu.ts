import * as Electron from "electron";
import { applicationMenuTemplate, textContextMenuTemplate } from "./DesktopApplicationMenu.logic.ts";

const WEBSITE = "https://agents.askorin.app";

export function installApplicationMenu() {
  const template = applicationMenuTemplate(process.platform, !Electron.app.isPackaged, () => void Electron.shell.openExternal(WEBSITE));
  Electron.Menu.setApplicationMenu(process.platform === "darwin" ? Electron.Menu.buildFromTemplate(template) : null);
  Electron.app.on("browser-window-created", (_event, window) => {
    if (process.platform !== "darwin") window.setMenu(null);
  });
  Electron.app.on("web-contents-created", (_event, contents) => {
    contents.on("before-input-event", (event, input) => {
      const key = input.key.toLowerCase();
      const inspect = key === "f12" || (["i", "j", "c"].includes(key) && ((input.control && input.shift) || (input.meta && input.alt)));
      const reload = key === "f5" || (key === "r" && (input.control || input.meta));
      if (inspect || reload) event.preventDefault();
    });
  });
  Electron.app.setAboutPanelOptions({ applicationName: "Mates", applicationVersion: Electron.app.getVersion() });
}

export function installTextContextMenu(contents: Electron.WebContents) {
  contents.on("context-menu", (_event, params) => {
    const template = textContextMenuTemplate(params);
    if (template) Electron.Menu.buildFromTemplate(template).popup();
  });
}
