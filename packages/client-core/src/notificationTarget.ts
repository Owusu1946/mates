/**
 * Where tapping a notification takes you, from the data the API sends with it (the phone's push
 * and the desktop's `notify` frame carry the same data). The order is the phone's
 * (apps/mobile/app/(app)/_layout.tsx): a morning brief, a reminder, a code run, return trips, a
 * screen of the app, a chat, the feed, then a plain https link. Each app maps the target to its own
 * screens. Everything in `data` is checked here; nothing else is trusted.
 */

/** A chat to open, with what to point at in it once it's open. */
export type ChatTarget = {
  chatId: string;
  /** A message in the chat: a code run's, a computer task's, a call's notes or a mission step. */
  messageId?: string;
  /** The background run (delegation) the notice is about. */
  delegationId?: string;
  computerGoalId?: string;
  deckId?: string;
};

export type NotificationTarget =
  /** Your morning brief: mark it viewed, then open its chat. */
  | { kind: "morningBrief"; id: string; chatId?: string }
  /** A reminder: its https link, else its chat, else just the app. */
  | { kind: "reminder"; url?: string; chatId?: string }
  /** A code run: its chat, else its https link, else just the app. */
  | ({ kind: "codeRun"; url?: string } & Partial<ChatTarget>)
  /** What mates did while you were away, these ones. */
  | { kind: "returnTrips"; ids: string[] }
  /** A screen of the app itself, like /friends, /computer or /page/<id>. */
  | { kind: "appPath"; path: string }
  | ({ kind: "chat" } & ChatTarget)
  /** One result in the feed. */
  | { kind: "feed"; delegationId: string }
  | { kind: "external"; url: string }
  | { kind: "none" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGE_ID = /^(?:(?:code|computer|call)_[0-9a-f-]{36}|mission_[0-9a-f-]{36}_\d+)$/i;
const APP_PATH = /^\/(?:[a-z-]+|page\/[0-9a-f-]{36})$/;
/** Chat ids are the API's own: mate_<id>, group ids, uuids. Nothing with spaces, slashes or markup. */
const CHAT_ID = /^[\w.:-]{1,200}$/;

const uuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const chatIdOf = (value: unknown) => (typeof value === "string" && CHAT_ID.test(value) ? value : undefined);
const httpsOf = (value: unknown) => {
  if (typeof value !== "string" || !value.startsWith("https://")) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
};

/** Drops the fields that aren't set, so targets compare and serialise cleanly. */
function defined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
}

/** What to point at in the chat, each field only when it's well formed. */
function chatExtras(data: Record<string, unknown>): Omit<ChatTarget, "chatId"> {
  return defined({
    messageId: typeof data.messageId === "string" && MESSAGE_ID.test(data.messageId) ? data.messageId : undefined,
    delegationId: uuid(data.delegationId) ? data.delegationId : undefined,
    computerGoalId: uuid(data.computerGoalId) ? data.computerGoalId : undefined,
    deckId: uuid(data.deckId) ? data.deckId : undefined,
  });
}

export function notificationTarget(value: unknown): NotificationTarget {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { kind: "none" };
  const data = value as Record<string, unknown>;
  const chatId = chatIdOf(data.chatId);

  if (uuid(data.morningBriefId)) return defined({ kind: "morningBrief", id: data.morningBriefId, chatId });
  if (typeof data.reminderId === "string") {
    const url = httpsOf(data.url);
    return url ? { kind: "reminder", url } : defined({ kind: "reminder", chatId });
  }
  if (typeof data.codeRunId === "string") {
    if (chatId) return { kind: "codeRun", chatId, ...chatExtras(data) };
    return defined({ kind: "codeRun", url: httpsOf(data.url) });
  }
  if (data.url === "/return-trips" && Array.isArray(data.returnTripIds)) {
    const ids = data.returnTripIds.filter(uuid).slice(0, 20);
    return ids.length ? { kind: "returnTrips", ids } : { kind: "none" };
  }
  if (typeof data.url === "string" && APP_PATH.test(data.url) && !chatId) return { kind: "appPath", path: data.url };
  if (chatId) return { kind: "chat", chatId, ...chatExtras(data) };
  if (typeof data.delegationId === "string" && /^[a-f0-9-]{36}$/i.test(data.delegationId)) return { kind: "feed", delegationId: data.delegationId };
  // Not on the phone yet: a notice that only carries a web link opens it in the browser.
  const url = httpsOf(data.url);
  return url ? { kind: "external", url } : { kind: "none" };
}
