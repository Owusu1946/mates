import * as Electron from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import iconPath from "../../../build/icon.png?asset";

let tray: Electron.Tray | null = null;
const runFile = promisify(execFile);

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
    return false;
  }
}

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
  if (process.platform !== "darwin") tray.on("click", showMain);
}
