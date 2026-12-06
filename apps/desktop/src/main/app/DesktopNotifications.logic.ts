import type { NotificationTarget } from "@muse-clone/client-core";

/**
 * The pure side of native notifications (DesktopNotifications.ts): this computer's switches, when
 * a notice is left unshown, the Windows toast, and one click opening one place.
 */

/** Settings → Notifications, as the page last sent them. Until it does, everything shows, with sound. */
/**
 * Settings → Notifications on this computer. `show` is the master switch (also this PC's `notify`
 * with the API, so the hello sends it); `badge` is the count on the taskbar or the Dock.
 */
export type NotificationPrefs = { show: boolean; done: boolean; needsYou: boolean; friends: boolean; sound: boolean; badge: boolean };
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = { show: true, done: true, needsYou: true, friends: true, sound: true, badge: true };

/**
 * The page's notification settings, or null when they aren't any. The page is never trusted.
 * `show` and `badge` came later: missing (an older page, or a kept file), they're on.
 */
export function parseNotificationPrefs(value: unknown): NotificationPrefs | null {
  if (typeof value !== "object" || value === null) return null;
  const { show, done, needsYou, friends, sound, badge } = value as Record<string, unknown>;
  if (typeof done !== "boolean" || typeof needsYou !== "boolean" || typeof friends !== "boolean" || typeof sound !== "boolean") return null;
  const flag = (value: unknown) => (typeof value === "boolean" ? value : true);
  return { show: flag(show), done, needsYou, friends, sound, badge: flag(badge) };
}

/**
 * Which switch a notice falls under. Friends' notices are friend requests and friends' mates
 * (/friends, a mate request); the API doesn't yet say whether the rest is "done" or "needs you",
 * so they show while either switch is on. Nothing shows with the master switch off.
 */
export function noticeAllowed(data: Record<string, unknown>, prefs: NotificationPrefs): boolean {
  if (!prefs.show) return false;
  const friends = data.url === "/friends" || typeof data.mateRequestId === "string";
  return friends ? prefs.friends : prefs.done || prefs.needsYou;
}

/** The chat a target opens, if it opens one. */
export function targetChat(target: NotificationTarget): string | null {
  switch (target.kind) {
    case "chat":
    case "morningBrief":
    case "codeRun":
      return target.chatId ?? null;
    case "reminder":
      return target.url ? null : (target.chatId ?? null);
    default:
      return null;
  }
}

/** The web page a target opens in the browser instead of the app: a link with no chat to open. */
export function externalOf(target: NotificationTarget): string | null {
  if (target.kind === "external") return target.url;
  if (target.kind === "reminder" || (target.kind === "codeRun" && !target.chatId)) return target.url ?? null;
  return null;
}

/** Left unshown: you're in the window, looking at the very chat it's about. */
export function alreadySeen(target: NotificationTarget, window: { focused: boolean; chatId: string | null }): boolean {
  const chat = targetChat(target);
  return window.focused && chat !== null && chat === window.chatId;
}

/** Text and attribute values for toast XML: the five characters XML reserves, and no control characters. */
export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * The Windows toast. Clicking it opens `launch` (a mates://open link) through the protocol, so it
 * works from the Action Center after Mates quit. toastXml replaces Electron's title, body, icon and
 * silent, so they're all written here. `icon` is a file path; Windows wants it as a file URL.
 */
export function toastXml({ title, body, launch, silent, icon }: { title: string; body: string; launch: string; silent: boolean; icon?: string }): string {
  const logo = icon ? `<image placement="appLogoOverride" hint-crop="circle" src="${escapeXml(fileUrl(icon))}"/>` : "";
  return [
    `<toast activationType="protocol" launch="${escapeXml(launch)}">`,
    `<visual><binding template="ToastGeneric">`,
    `<text>${escapeXml(title)}</text>`,
    body ? `<text>${escapeXml(body)}</text>` : "",
    logo,
    `</binding></visual>`,
    silent ? `<audio silent="true"/>` : "",
    `</toast>`,
  ].join("");
}

/** A Windows or POSIX path as a file:// URL. */
function fileUrl(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  return `file:///${encodeURI(slashed.replace(/^\/+/, "")).replace(/#/g, "%23").replace(/\?/g, "%3F")}`;
}

/**
 * One click, one place. A toast may open Mates twice on Windows (its click while Mates runs, and
 * the mates://open link it launches), so the same target within a few seconds counts once.
 */
export class RecentOpens {
  private readonly seen = new Map<string, number>();
  private readonly windowMs: number;
  constructor(windowMs = 5_000) {
    this.windowMs = windowMs;
  }

  /** Whether this target is new: not opened in the last few seconds. */
  fresh(target: NotificationTarget, now: number): boolean {
    for (const [key, at] of this.seen) if (now - at >= this.windowMs) this.seen.delete(key);
    const key = JSON.stringify(target);
    if (this.seen.has(key)) return false;
    this.seen.set(key, now);
    return true;
  }
}
