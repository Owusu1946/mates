/**
 * The settings that change how the app itself behaves, set from Settings and applied in the main
 * process: opening at login (hidden, in the tray), what closing the window does, the summon bar's
 * shortcut, and the notch on a Mac. Anything the page sends is checked here first; the page is
 * never trusted. The main process also keeps its own copy (desktop-prefs.json), so an app started
 * at login with no window still knows them.
 */

export type DesktopPrefs = {
  openAtLogin: boolean;
  /** Opened at login, Mates starts in the tray without its window. */
  startHidden: boolean;
  /** Closing the window leaves Mates in the tray, so the summon bar still works. Off, it quits. */
  keepRunning: boolean;
  summonShortcut: string;
  notch: boolean;
};

/** Shortcuts the summon bar may use: ones that don't fight with common apps. */
export const SUMMON_SHORTCUT_CHOICES = ["Alt+Space", "Control+Shift+Space", "Control+Alt+M", "Command+Shift+Space"] as const;

/** A new install opens at login, hidden; someone who already chose keeps their choice (the page sends it). */
export const DEFAULT_DESKTOP_PREFS: DesktopPrefs = { openAtLogin: true, startHidden: true, keepRunning: true, summonShortcut: "Alt+Space", notch: true };

/** The argument a login item starts Mates with, so it opens in the tray. */
export const HIDDEN_ARG = "--hidden";

/** Preferences from the page or the kept file, or null when they aren't any. Unknown shortcuts fall back to the default. */
export function parseDesktopPrefs(value: unknown): DesktopPrefs | null {
  if (typeof value !== "object" || value === null) return null;
  const { openAtLogin, startHidden, keepRunning, summonShortcut, notch } = value as Record<string, unknown>;
  if (typeof openAtLogin !== "boolean" || typeof keepRunning !== "boolean" || typeof notch !== "boolean") return null;
  const shortcut = SUMMON_SHORTCUT_CHOICES.includes(summonShortcut as (typeof SUMMON_SHORTCUT_CHOICES)[number]) ? (summonShortcut as string) : DEFAULT_DESKTOP_PREFS.summonShortcut;
  // Saved before there was a choice: hidden, the default.
  return { openAtLogin, startHidden: typeof startHidden === "boolean" ? startHidden : DEFAULT_DESKTOP_PREFS.startHidden, keepRunning, summonShortcut: shortcut, notch };
}

/** The kept file's preferences, or null on a first run (no file) or when it can't be read. */
export function parsePrefsFile(raw: string | null): DesktopPrefs | null {
  if (!raw) return null;
  try {
    return parseDesktopPrefs(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** The choices that make sense on this system: ⌘ ones on a Mac, Ctrl ones elsewhere. */
export function shortcutChoices(platform: string): string[] {
  return SUMMON_SHORTCUT_CHOICES.filter((choice) => (platform === "darwin" ? !choice.startsWith("Control") : !choice.startsWith("Command")));
}

/**
 * What app.setLoginItemSettings gets: on Windows the login item starts Mates with --hidden. A Mac
 * has no such argument (macOS 13+ login items can't open hidden), so it starts hidden when it sees
 * it was opened at login (startsHidden). Null on Linux, which uses an autostart file instead.
 */
export function loginItemSettings(prefs: Pick<DesktopPrefs, "openAtLogin" | "startHidden">, platform: string): { openAtLogin: boolean; args?: string[] } | null {
  if (platform === "win32") return { openAtLogin: prefs.openAtLogin, args: prefs.startHidden ? [HIDDEN_ARG] : [] };
  if (platform === "darwin") return { openAtLogin: prefs.openAtLogin };
  return null;
}

/** A path quoted for a .desktop file's Exec key (the XDG Desktop Entry spec's rules). */
const quoteExec = (path: string) => `"${path.replace(/[\\"`$]/g, (char) => `\\${char}`)}"`;

/** The autostart entry Linux desktops read from ~/.config/autostart, starting Mates (hidden, when chosen). */
export function autostartEntry(exec: string, hidden: boolean): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Mates",
    "Comment=Your crew of AI mates",
    `Exec=${quoteExec(exec)}${hidden ? ` ${HIDDEN_ARG}` : ""}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

/**
 * Whether this launch starts in the tray, without the window: a login item's --hidden (Windows,
 * Linux), or on a Mac, opened at login with "start hidden" on.
 */
export function startsHidden({ argv, platform, openedAtLogin, startHidden }: { argv: readonly string[]; platform: string; openedAtLogin: boolean; startHidden: boolean }): boolean {
  if (argv.includes(HIDDEN_ARG)) return true;
  return platform === "darwin" && openedAtLogin && startHidden;
}
