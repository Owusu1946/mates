import { THEMES } from "../theme/appearance.logic.ts";

/** Navigation and searchable setting names. Keep names aligned with their settings pages. */
export const SETTINGS_GROUPS = [
  [
    { id: "account", label: "Account", icon: "user", settings: ["Devices", "Sign out", "Delete account"] },
    { id: "usage", label: "Usage", icon: "clock", settings: ["Current session", "This week", "What counts", "Plans"] },
  ],
  [
    { id: "mates", label: "Mates", icon: "users", settings: ["Morning brief", "Time", "On weekends too", "Learn my habits", "Learn from my apps", "Meeting prep", "Allowed without asking"] },
    { id: "memory", label: "Memory", icon: "brain", settings: ["Save automatically", "Use past chats", "About you", "Search memories", "Edit memory", "Export memories"] },
    { id: "apps", label: "Apps", icon: "grid", settings: ["Connect an app", "Connected apps", "Disconnect"] },
    { id: "texting", label: "Text your mates", icon: "message", settings: ["Link a phone", "Link another phone", "Messages", "SMS", "Unlink"] },
    { id: "shared", label: "Shared pages", icon: "share", settings: ["Visitors can ask the mate", "Turn off link"] },
    { id: "notifications", label: "Notifications", icon: "bell", settings: ["Show notifications on this computer", "A mate needs you", "A mate is done", "A friend's mate asks something", "Play a sound", "Badge", "Start Mates when you sign in to your computer", "Open at login", "Start in the background", "Mates reach out", "Quiet hours"] },
  ],
  [
    { id: "appearance", label: "Appearance", icon: "sun", settings: ["Color scheme", "System", "Light", "Dark", "Theme", ...THEMES.map((theme) => theme.label), "Chat activity"] },
    { id: "voice", label: "Keyboard & voice", icon: "keyboard", settings: ["Hold Space to talk", "Captions on calls", "Shortcuts", "Search and commands", "Settings", "New mate or group"] },
    { id: "computer", label: "This computer", icon: "monitor", settings: ["Keep running when closed", "Summon bar", "Shortcut", "Live in the notch", "Privacy", "Let mates see my screen"] },
    { id: "coding", label: "Coding", icon: "branch", settings: ["Coding tools", "Projects", "Diff panel", "Terminal", "GitHub"] },
    { id: "about", label: "About", icon: "info", settings: ["Version", "Updates", "Update automatically", "Update track", "Stable", "Nightly"] },
  ],
] as const;

/** Match every word across a section and its options, without loading pages or their data. */
export function searchSettings(query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return SETTINGS_GROUPS.flat().filter((section) => {
    const text = [section.label, ...section.settings].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  }).map((section) => ({
    ...section,
    matches: section.settings.filter((setting) => words.some((word) => setting.toLowerCase().includes(word))),
  }));
}
