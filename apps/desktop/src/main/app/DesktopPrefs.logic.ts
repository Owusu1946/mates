export type DesktopPrefs = {
  openAtLogin: boolean;
  startHidden: boolean;
  keepRunning: boolean;
  summonShortcut: string;
  notch: boolean;
};

export const SUMMON_SHORTCUT_CHOICES = ["Alt+Space", "Control+Shift+Space", "Control+Alt+M", "Command+Shift+Space"] as const;

export const DEFAULT_DESKTOP_PREFS: DesktopPrefs = { openAtLogin: true, startHidden: true, keepRunning: true, summonShortcut: "Alt+Space", notch: true };

export const HIDDEN_ARG = "--hidden";

export function parseDesktopPrefs(value: unknown): DesktopPrefs | null {
  if (typeof value !== "object" || value === null) return null;
  const { openAtLogin, startHidden, keepRunning, summonShortcut, notch } = value as Record<string, unknown>;
  if (typeof openAtLogin !== "boolean" || typeof keepRunning !== "boolean" || typeof notch !== "boolean") return null;
  const shortcut = SUMMON_SHORTCUT_CHOICES.includes(summonShortcut as (typeof SUMMON_SHORTCUT_CHOICES)[number]) ? (summonShortcut as string) : DEFAULT_DESKTOP_PREFS.summonShortcut;
  return { openAtLogin, startHidden: typeof startHidden === "boolean" ? startHidden : DEFAULT_DESKTOP_PREFS.startHidden, keepRunning, summonShortcut: shortcut, notch };
}

export function parsePrefsFile(raw: string | null): DesktopPrefs | null {
  if (!raw) return null;
  try {
    return parseDesktopPrefs(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function shortcutChoices(platform: string): string[] {
  return SUMMON_SHORTCUT_CHOICES.filter((choice) => (platform === "darwin" ? !choice.startsWith("Control") : !choice.startsWith("Command")));
}

// macOS 13+ login items cannot start hidden via arguments; detect login launches separately.
export function loginItemSettings(prefs: Pick<DesktopPrefs, "openAtLogin" | "startHidden">, platform: string): { openAtLogin: boolean; args?: string[] } | null {
  if (platform === "win32") return { openAtLogin: prefs.openAtLogin, args: prefs.startHidden ? [HIDDEN_ARG] : [] };
  if (platform === "darwin") return { openAtLogin: prefs.openAtLogin };
  return null;
}

const quoteExec = (path: string) => `"${path.replace(/[\\"`$]/g, (char) => `\\${char}`)}"`;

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

export function startsHidden({ argv, platform, openedAtLogin, startHidden }: { argv: readonly string[]; platform: string; openedAtLogin: boolean; startHidden: boolean }): boolean {
  if (argv.includes(HIDDEN_ARG)) return true;
  return platform === "darwin" && openedAtLogin && startHidden;
}
