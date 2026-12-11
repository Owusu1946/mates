export type Preferences = {
  desktop: { openAtLogin: boolean; startHidden: boolean; keepRunning: boolean; summonShortcut: string; notch: boolean };
  memory: { enabled: boolean; saveAutomatically: boolean; referenceChats: boolean };
  noticed: { habits: boolean; apps: boolean; meetingPrep: boolean };
  brief: { on: boolean; time: string; weekends: boolean };
  /** On this computer only; quiet hours and how often mates reach out are your account's (remote/notificationSettings.ts). */
  notifications: { show: boolean; done: boolean; needsYou: boolean; friends: boolean; sound: boolean; badge: boolean };
  voice: { captions: boolean; holdSpace: boolean };
  privacy: { snapshot: boolean };
  updates: { automatic: boolean; track: "stable" | "nightly" };
};

export const DEFAULT_PREFERENCES: Preferences = {
  desktop: { openAtLogin: true, startHidden: true, keepRunning: true, summonShortcut: "Alt+Space", notch: true },
  memory: { enabled: true, saveAutomatically: true, referenceChats: true },
  noticed: { habits: true, apps: false, meetingPrep: true },
  brief: { on: true, time: "7:00", weekends: false },
  notifications: { show: true, done: true, needsYou: true, friends: true, sound: true, badge: true },
  voice: { captions: true, holdSpace: true },
  privacy: { snapshot: false },
  updates: { automatic: true, track: "stable" },
};

function merge<T extends Record<string, unknown>>(defaults: T, saved: unknown): T {
  if (typeof saved !== "object" || saved === null) return defaults;
  const out = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    const value = (saved as Record<string, unknown>)[key as string];
    if (typeof value === typeof defaults[key]) out[key] = value as T[keyof T];
  }
  return out;
}

export function parsePreferences(saved: string | null): Preferences {
  if (!saved) return DEFAULT_PREFERENCES;
  try {
    const value = JSON.parse(saved) as Record<string, unknown>;
    const preferences = Object.fromEntries(Object.entries(DEFAULT_PREFERENCES).map(([section, defaults]) => [section, merge(defaults, value[section])])) as Preferences;
    const updates = value.updates;
    if (typeof updates === "object" && updates !== null) {
      const savedUpdates = updates as Record<string, unknown>;
      preferences.updates.track = savedUpdates.track === "nightly" || savedUpdates.track === "stable"
        ? savedUpdates.track
        : savedUpdates.track === undefined && savedUpdates.beta === true ? "nightly" : "stable";
    }
    return preferences;
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function shortcutLabel(accelerator: string, platform: string): string {
  if (platform !== "darwin") return accelerator.replace("Control", "Ctrl");
  return accelerator.replace("Command+", "⌘").replace("Shift+", "⇧").replace("Alt+", "⌥");
}
