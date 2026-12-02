import type { ChatSummary } from "../mates/data";

const isPinnedMate = (chat: ChatSummary) => chat.kind === "mate" && !!chat.pinnedAt;

function activityAt(chat: ChatSummary) {
  if (chat.preview?.at) return Date.parse(chat.preview.at);
  // An empty group should not jump above active mate chats just because it was created recently.
  return chat.kind === "group" ? 0 : Date.parse(chat.updatedAt);
}

/** Pinned mate chats come first in pin order; all other chats follow recent activity. */
export function sortInboxChats(chats: ChatSummary[]) {
  return [...chats].sort((a, b) => {
    const aPinned = isPinnedMate(a);
    const bPinned = isPinnedMate(b);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    if (aPinned && bPinned) return Date.parse(a.pinnedAt!) - Date.parse(b.pinnedAt!);
    return activityAt(b) - activityAt(a);
  });
}
