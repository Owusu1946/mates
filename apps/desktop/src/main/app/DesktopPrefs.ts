import * as Electron from "electron";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { NotchControl } from "../notch/NotchWindow.ts";
import type { Summon } from "../summon/SummonWindow.ts";
import { autostartEntry, DEFAULT_DESKTOP_PREFS, loginItemSettings, parseDesktopPrefs, parsePrefsFile, shortcutChoices, startsHidden, type DesktopPrefs } from "./DesktopPrefs.logic.ts";

/**
 * Applies Settings' choices about the app itself: opening at login (hidden, in the tray), what
 * closing the window does, the summon shortcut and the notch. The page sends them on start and on
 * every change; it can ask for the version and the shortcuts it may offer.
 *
 * They're also kept in desktop-prefs.json under userData, so a launch with no window (at login,
 * hidden) applies them without the page. With no file yet, the defaults hold until the page sends
 * its own, which keep any choice made before (the page's saved settings win).
 */

const prefsFile = () => NodePath.join(Electron.app.getPath("userData"), "desktop-prefs.json");

/** The kept preferences, or null on a first run. Readable before Electron is ready. */
export function readSavedPrefs(): DesktopPrefs | null {
  try {
    return parsePrefsFile(NodeFS.readFileSync(prefsFile(), "utf8"));
  } catch {
    return null;
  }
}

function savePrefs(prefs: DesktopPrefs) {
  try {
    NodeFS.writeFileSync(prefsFile(), JSON.stringify(prefs));
  } catch {
    // Not kept: they still apply until Mates quits, and the page sends them again next time.
  }
}

/** Whether this launch starts in the tray, without opening the window (a login item's launch). */
export function launchedHidden(): boolean {
  const saved = readSavedPrefs() ?? DEFAULT_DESKTOP_PREFS;
  const openedAtLogin = process.platform === "darwin" && Electron.app.getLoginItemSettings().wasOpenedAtLogin;
  return startsHidden({ argv: process.argv, platform: process.platform, openedAtLogin, startHidden: saved.openAtLogin && saved.startHidden });
}

/**
 * Linux has no login items in Electron: an autostart entry in ~/.config/autostart does it, as most
 * desktop apps do. An AppImage starts from its own file ($APPIMAGE), not the mount it runs from.
 */
function applyLinuxAutostart(prefs: DesktopPrefs) {
  const dir = NodePath.join(process.env.XDG_CONFIG_HOME || NodePath.join(NodeOS.homedir(), ".config"), "autostart");
  const file = NodePath.join(dir, "mates.desktop");
  try {
    if (!prefs.openAtLogin) return NodeFS.rmSync(file, { force: true });
    NodeFS.mkdirSync(dir, { recursive: true });
    NodeFS.writeFileSync(file, autostartEntry(process.env.APPIMAGE || process.execPath, prefs.startHidden));
  } catch (error) {
    console.warn("autostart_failed", error instanceof Error ? error.message : String(error));
  }
}

export function installDesktopPrefs({ summon, notch }: { summon: Summon; notch: NotchControl }) {
  const saved = readSavedPrefs();
  let prefs: DesktopPrefs = saved ?? DEFAULT_DESKTOP_PREFS;
  // What the system was last told about opening at login, so it's told again only on a change.
  let applied: string | null = null;

  const applyLogin = (next: DesktopPrefs) => {
    // Only an installed app: in development it would start Electron itself at login.
    if (!Electron.app.isPackaged) return;
    const key = JSON.stringify([next.openAtLogin, next.startHidden]);
    if (key === applied) return;
    applied = key;
    const settings = loginItemSettings(next, process.platform);
    if (settings) Electron.app.setLoginItemSettings(settings);
    else if (process.platform === "linux") applyLinuxAutostart(next);
  };

  const apply = (next: DesktopPrefs) => {
    applyLogin(next);
    summon.setShortcut(next.summonShortcut);
    notch.setEnabled(next.notch);
    prefs = next;
  };

  // Kept from before: applied now, so a launch with no window has them too.
  if (saved) apply(saved);

  Electron.ipcMain.on("mates:desktop-prefs", (_event, value: unknown) => {
    const next = parseDesktopPrefs(value);
    if (!next) return;
    apply(next);
    if (JSON.stringify(next) !== JSON.stringify(readSavedPrefs())) savePrefs(next);
  });

  Electron.ipcMain.handle("mates:app-info", () => ({
    version: Electron.app.getVersion(),
    shortcut: summon.shortcut,
    shortcutChoices: shortcutChoices(process.platform),
  }));

  return { quitOnClose: () => !prefs.keepRunning };
}
