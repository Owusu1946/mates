import * as Electron from "electron";
import { fromAppPage } from "../pc/DeviceLink.logic.ts";
import { dockBadge, overlayLabel, parseBadgeCount, redDot, shouldFlash } from "./DesktopBadge.logic.ts";

/**
 * How many results need you, on the app's icon: a red dot over the taskbar button on Windows (and
 * the button flashes when more arrive while you're elsewhere), the count on the Dock on a Mac, and
 * the launcher's count on Linux where the desktop supports it. The main page sends the count
 * (`mates:badge`) whenever What mates did changes; 0 clears it.
 */
export function installBadge(appOrigins: string[]) {
  let count = 0;
  // The first count a page sends is where it starts, not news: no flash for it.
  let known = false;
  let dot: Electron.NativeImage | null = null;
  // Windows that stop flashing once you're back in them.
  const watched = new WeakSet<Electron.BrowserWindow>();

  Electron.ipcMain.on("mates:badge", (event, value: unknown) => {
    if (event.senderFrame?.parent !== null || !fromAppPage(event.senderFrame?.url, appOrigins)) return;
    const next = parseBadgeCount(value);
    if (next === null) return;
    const window = Electron.BrowserWindow.fromWebContents(event.sender);
    const before = known ? count : next;
    known = true;
    count = next;

    if (process.platform === "darwin") Electron.app.dock?.setBadge(dockBadge(next));
    else if (process.platform === "linux") Electron.app.setBadgeCount(next);
    else if (process.platform === "win32" && window && !window.isDestroyed()) {
      if (next > 0) {
        dot ??= Electron.nativeImage.createFromBitmap(redDot(16), { width: 16, height: 16 });
        window.setOverlayIcon(dot, overlayLabel(next));
      } else window.setOverlayIcon(null, "");
    }
    // Windows and Linux: the taskbar button asks for attention until you come back to the window.
    if (window && !window.isDestroyed() && process.platform !== "darwin" && shouldFlash(before, next, window.isFocused())) {
      window.flashFrame(true);
      if (!watched.has(window)) {
        watched.add(window);
        window.on("focus", () => window.flashFrame(false));
      }
    }
  });
}
