import * as Electron from "electron";
import { externalUrl, isAllowedPermission, isAppUrl } from "./DesktopWebLinks.logic.ts";

export function installWebLinkGuards(appEntry: string, exempt: (contents: Electron.WebContents) => boolean = () => false) {
  Electron.app.on("web-contents-created", (_event, contents) => {
    if (exempt(contents)) return;
    const block = (event: { preventDefault(): void }, url: string) => {
      if (!isAppUrl(url, appEntry)) event.preventDefault();
    };
    contents.on("will-navigate", block);
    contents.on("will-redirect", block);
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      const external = externalUrl(url);
      if (external) void Electron.shell.openExternal(external);
      return { action: "deny" };
    });
  });

  Electron.session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const camera = permission === "media" && "mediaTypes" in details && (details.mediaTypes ?? []).includes("video");
    callback(!camera && isAllowedPermission(permission, contents.getURL(), appEntry));
  });
  Electron.session.defaultSession.setPermissionCheckHandler((contents, permission) => (contents ? isAllowedPermission(permission, contents.getURL(), appEntry) : false));
}
