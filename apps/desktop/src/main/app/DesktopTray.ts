import * as Electron from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import iconPath from "../../../build/icon.png?asset";

// Kept for the app's lifetime: a tray that's garbage-collected disappears from the screen.
let tray: Electron.Tray | null = null;
const runFile = promisify(execFile);

/** Wayland has no legacy GTK tray; only create an icon when a StatusNotifier host can show it. */
async function hasWaylandTrayHost() {
  try {
    const { stdout } = await runFile("dbus-send", [
      "--session", "--print-reply", "--reply-timeout=1000",
      "--dest=org.kde.StatusNotifierWatcher", "/StatusNotifierWatcher",
      "org.freedesktop.DBus.Properties.Get",
      "string:org.kde.StatusNotifierWatcher", "string:IsStatusNotifierHostRegistered",
    ], { timeout: 1500 });
    return /boolean\s+true\b/.test(stdout);
  } catch {
    // No host, unavailable session bus or missing dbus-send: there is no confirmed tray to use.
    return false;
  }
}

/**
 * Mates in the tray (the menu bar on a Mac), so it's still there with the window closed: open the
 * app, ask a mate from the summon bar, or quit. Who's working, Pause and See activity join it
 * with lending (desktop-app.md, "Tray / menu bar").
 */
export async function installTray({ showMain, summon, summonLabel }: { showMain: () => void; summon: () => void; summonLabel: string | null }) {
  const wayland = process.platform === "linux"
    && Boolean(process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === "wayland")
    && Electron.app.commandLine.getSwitchValue("ozone-platform") !== "x11";
  if (wayland) {
    let quitting = false;
    const onQuit = () => { quitting = true; };
    Electron.app.once("before-quit", onQuit);
    const available = await hasWaylandTrayHost();
    Electron.app.removeListener("before-quit", onQuit);
    if (!available || quitting) return;
  }
  const size = process.platform === "darwin" ? 18 : 16;
  tray = new Electron.Tray(Electron.nativeImage.createFromPath(iconPath).resize({ width: size, height: size }));
  tray.setToolTip("Mates");
  tray.setContextMenu(
    Electron.Menu.buildFromTemplate([
      { label: "Open Mates", click: showMain },
      { label: summonLabel ? `Ask a mate…    ${summonLabel}` : "Ask a mate…", click: summon },
      { type: "separator" },
      { label: "Quit Mates", role: "quit" },
    ]),
  );
  // Windows and Linux open the app on a click; the menu is on right-click. A Mac shows the menu.
  if (process.platform !== "darwin") tray.on("click", showMain);
}
