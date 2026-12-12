export type Seen = {
  since: number;
  chats: Record<string, number>;
};

export function isUnread(chat: { id: string; at: string | null; lastFrom: string | null }, seen: Seen): boolean {
  if (!chat.at || chat.lastFrom === "you") return false;
  const at = Date.parse(chat.at);
  return Number.isFinite(at) && at > Math.max(seen.since, seen.chats[chat.id] ?? 0);
}

export function parseSeen(raw: string | null, now: number): Seen {
  try {
    const value = JSON.parse(raw ?? "") as Partial<Seen>;
    if (typeof value.since !== "number" || !value.chats || typeof value.chats !== "object") throw new Error("malformed");
    const chats = Object.fromEntries(Object.entries(value.chats).filter((entry): entry is [string, number] => typeof entry[1] === "number"));
    return { since: value.since, chats };
  } catch {
    return { since: now, chats: {} };
  }
}

export const markSeen = (seen: Seen, chatId: string, at: number): Seen => (at > (seen.chats[chatId] ?? 0) ? { ...seen, chats: { ...seen.chats, [chatId]: at } } : seen);
