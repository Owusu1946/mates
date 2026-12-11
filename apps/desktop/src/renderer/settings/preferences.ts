import { useSyncExternalStore } from "react";
import { DEFAULT_PREFERENCES, parsePreferences, type Preferences } from "./preferences.logic.ts";
import { platform } from "../platform.ts";



const KEY = "mates.preferences";
const listeners = new Set<() => void>();

function read() {
  try {
    return parsePreferences(localStorage.getItem(KEY));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

let current = read();
platform.setDesktopPreferences(current.desktop);
const sendNotificationPrefs = () => platform.setNotificationPreferences(current.notifications);
sendNotificationPrefs();

export function setPreference<K extends keyof Preferences>(section: K, change: Partial<Preferences[K]>) {
  current = { ...current, [section]: { ...current[section], ...change } };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
  }
  if (section === "desktop") platform.setDesktopPreferences(current.desktop);
  if (section === "notifications") sendNotificationPrefs();
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function usePreferences() {
  return useSyncExternalStore(subscribe, () => current);
}
