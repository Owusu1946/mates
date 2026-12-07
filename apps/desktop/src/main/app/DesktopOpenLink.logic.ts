import { notificationTarget, type NotificationTarget } from "@muse-clone/client-core";
import { APP_SCHEME } from "./DesktopScheme.logic.ts";

/**
 * mates://open?… opens Mates at the place a notification points to. Windows starts it when you
 * click a toast after Mates quit (DesktopNotifications.ts), and any mates:// link reaches the app
 * the same way (argv at start, `second-instance`, `open-url` on a Mac). The host is `open`, so it
 * never meets mates://app, where the pages live and Clerk's sign-in comes back.
 *
 * The link carries the notice's data under short names and is read back through the same
 * notificationTarget as a live click, so both go to the same place and are checked the same way.
 * Any website can open a mates:// link, so it can only move around the app (or open an https page).
 */
export const OPEN_HOST = "open";

/** The link's names for the notice's data fields. */
const PARAMS = {
  chat: "chatId",
  message: "messageId",
  run: "delegationId",
  goal: "computerGoalId",
  deck: "deckId",
  brief: "morningBriefId",
  reminder: "reminderId",
  code: "codeRunId",
  url: "url",
} as const;

/** The mates://open link for a notice's data: only the fields routing reads, each a short string. */
export function openLink(data: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [name, field] of Object.entries(PARAMS)) {
    const value = data[field];
    if (typeof value === "string" && value.length <= 300) params.set(name, value);
  }
  if (Array.isArray(data.returnTripIds)) {
    const ids = data.returnTripIds.filter((id): id is string => typeof id === "string" && id.length <= 40).slice(0, 20);
    if (ids.length) params.set("trips", ids.join(","));
  }
  const query = params.toString();
  return `${APP_SCHEME}://${OPEN_HOST}${query ? `?${query}` : ""}`;
}

/** Where a mates://open link goes, or null when it isn't one (mates://app, Clerk's return, anything else). */
export function parseOpenLink(link: string): NotificationTarget | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== OPEN_HOST || (url.pathname !== "" && url.pathname !== "/")) return null;
  const data: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(PARAMS)) {
    const value = url.searchParams.get(name);
    if (value !== null) data[field] = value;
  }
  const trips = url.searchParams.get("trips");
  if (trips) data.returnTripIds = trips.split(",");
  return notificationTarget(data);
}

/** The mates://open link Mates was started with, if any (Windows and Linux pass it as an argument). */
export function findOpenLink(argv: readonly string[]): string | null {
  return argv.find((arg) => parseOpenLink(arg) !== null) ?? null;
}
