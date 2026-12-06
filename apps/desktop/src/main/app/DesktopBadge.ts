import * as Electron from "electron";
import { fromAppPage } from "../pc/DeviceLink.logic.ts";
import { dockBadge, overlayLabel, parseBadgeCount, redDot, shouldFlash, shownCount } from "./DesktopBadge.logic.ts";

/**
 * How many results need you, on the app's icon: a red dot over the taskbar button on Windows (and
 * the button flashes when more arrive while you're elsewhere), the count on the Dock on a Mac, and
 * the launcher's count on Linux where the desktop supports it. The main page sends the count
 * (`mates:badge`) whenever What mates did changes; 0 clears it.
 *
 * Settings → Notifications can turn the badge off (`badge`): it's cleared at once and not set
 * again, and nothing flashes, until it's turned back on, when the last count shows again.
 */
export function installBadge(appOrigins: string[], settings: { badgeOn: () => boolean; onChange: (listener: () => void) => () => void }) {
  let count = 0;
  // The first count a page sends is where it starts, not news: no flash for it.
  let known = false;
  let dot: Electron.NativeImage | null = null;
  // The window the last count came from, for its taskbar button.
  let last: Electron.BrowserWindow | null = null;
  // Windows that stop flashing once you're back in them.
  const watched = new WeakSet<Electron.BrowserWindow>();

  /** Puts a count on the icon: the Dock, the launcher, or the window's taskbar button. */
  const show = (shown: number, window: Electron.BrowserWindow | null) => {
    if (process.platform === "darwin") Electron.app.dock?.setBadge(dockBadge(shown));
    else if (process.platform === "linux") Electron.app.setBadgeCount(shown);
    else if (process.platform === "win32" && window && !window.isDestroyed()) {
      if (shown > 0) {
        dot ??= Electron.nativeImage.createFromBitmap(redDot(16), { width: 16, height: 16 });
        window.setOverlayIcon(dot, overlayLabel(shown));
      } else window.setOverlayIcon(null, "");
    }
  };

  settings.onChange(() => {
    const on = settings.badgeOn();
    show(shownCount(count, on), last);
    if (!on && last && !last.isDestroyed()) last.flashFrame(false);
  });

  Electron.ipcMain.on("mates:badge", (event, value: unknown) => {
    if (event.senderFrame?.parent !== null || !fromAppPage(event.senderFrame?.url, appOrigins)) return;
    const next = parseBadgeCount(value);
    if (next === null) return;
    const window = Electron.BrowserWindow.fromWebContents(event.sender);
    const before = known ? count : next;
    known = true;
    count = next;
    last = window;
    const on = settings.badgeOn();
    show(shownCount(next, on), window);
    // Windows and Linux: the taskbar button asks for attention until you come back to the window.
    if (on && window && !window.isDestroyed() && process.platform !== "darwin" && shouldFlash(before, next, window.isFocused())) {
      window.flashFrame(true);
      if (!watched.has(window)) {
        watched.add(window);
        window.on("focus", () => window.flashFrame(false));
      }
    }
  });
}
