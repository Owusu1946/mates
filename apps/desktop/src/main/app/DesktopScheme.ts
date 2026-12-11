import * as Electron from "electron";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { faviconResponse, logoResponse } from "./DesktopFavicons.ts";
import { APP_SCHEME, faviconSite, logoSource, rendererFile } from "./DesktopScheme.logic.ts";

export function registerDevProtocolClient() {
  if (!process.defaultApp || process.argv.length < 2) return;
  Electron.app.setAsDefaultProtocolClient(APP_SCHEME, process.execPath, [NodePath.resolve(process.argv[1]!)]);
}

export function serveRenderer(root: string) {
  Electron.protocol.handle(APP_SCHEME, (request) => {
    const site = faviconSite(request.url);
    if (site) return faviconResponse(site);
    const logo = logoSource(request.url);
    if (logo) return logoResponse(logo);
    const file = rendererFile(request.url, root);
    if (!file) return new Response("Not found", { status: 404 });
    return Electron.net.fetch(NodeURL.pathToFileURL(file).href);
  });
}
