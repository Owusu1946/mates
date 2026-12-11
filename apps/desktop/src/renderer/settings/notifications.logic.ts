/**
 * Your account's notification settings, as Settings → Notifications shows them: each mate has a
 * mode and quiet hours on the API (GET/PUT /v1/mates/:id/notification-settings), and the phone
 * and this computer both follow them. The page shows one set for all mates and saves it to each.
 */

/** How a mate reaches you on its own; results of what you asked for always arrive. */
export type NotificationMode = "normal" | "urgent_only" | "off";

export type MateNotificationSettings = { mateId: string; mode: NotificationMode; quietStart: string; quietEnd: string; timezone: string };
export type NotificationSettingsInput = Pick<MateNotificationSettings, "mode" | "quietStart" | "quietEnd">;

export const MODE_OPTIONS: { value: NotificationMode; label: string }[] = [
  { value: "normal", label: "Everything" },
  { value: "urgent_only", label: "Only urgent" },
  { value: "off", label: "Off" },
];

/** The API's own default, used when quiet hours are turned back on. */
export const DEFAULT_QUIET = { quietStart: "22:00", quietEnd: "07:00" } as const;
/** The API reads the same start and end as no quiet hours. */
export const NO_QUIET = { quietStart: "00:00", quietEnd: "00:00" } as const;

export const quietOn = (settings: Pick<MateNotificationSettings, "quietStart" | "quietEnd">) => settings.quietStart !== settings.quietEnd;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Times every 15 minutes through the day, as "HH:MM". A saved time off that grid (set some other
 * way) is kept in the list, in order, so the picker can still show it.
 */
export function quarterHours(current?: string): { value: string; label: string }[] {
  const times = Array.from({ length: 96 }, (_, index) => `${String(Math.floor(index / 4)).padStart(2, "0")}:${String((index % 4) * 15).padStart(2, "0")}`);
  if (current && TIME.test(current) && !times.includes(current)) times.push(current);
  return times.sort().map((time) => ({ value: time, label: time }));
}

export type SettingsSummary = NotificationSettingsInput & { timezone: string; differ: boolean };

/**
 * One set for all mates: the first mate's (the lead's, as the list comes), and whether any other
 * mate's mode or quiet hours differ. Null with no mates.
 */
export function summarize(list: MateNotificationSettings[]): SettingsSummary | null {
  const [first] = list;
  if (!first) return null;
  const same = (other: MateNotificationSettings) => other.mode === first.mode && other.quietStart === first.quietStart && other.quietEnd === first.quietEnd;
  return { mode: first.mode, quietStart: first.quietStart, quietEnd: first.quietEnd, timezone: first.timezone, differ: !list.every(same) };
}

/** What quiet hours do, in a line. */
export function quietText(settings: Pick<MateNotificationSettings, "quietStart" | "quietEnd">): string {
  return quietOn(settings) ? `From ${settings.quietStart} to ${settings.quietEnd}, only what's urgent reaches you. The rest waits until ${settings.quietEnd}.` : "Your mates can reach you at any hour.";
}
