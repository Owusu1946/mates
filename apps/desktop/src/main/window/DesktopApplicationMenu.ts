import * as Electron from "electron";
import { applicationMenuTemplate, textContextMenuTemplate } from "./DesktopApplicationMenu.logic.ts";

const WEBSITE = "https://agents.askorin.app";

export function installApplicationMenu() {
  const template = applicationMenuTemplate(process.platform, !Electron.app.isPackaged, () => void Electron.shell.openExternal(WEBSITE));
  Electron.Menu.setApplicationMenu(Electron.Menu.buildFromTemplate(template));
  Electron.app.setAboutPanelOptions({ applicationName: "Mates", applicationVersion: Electron.app.getVersion() });
}

export function installTextContextMenu(contents: Electron.WebContents) {
  contents.on("context-menu", (_event, params) => {
    const template = textContextMenuTemplate(params);
    if (template) Electron.Menu.buildFromTemplate(template).popup();
  });
}
