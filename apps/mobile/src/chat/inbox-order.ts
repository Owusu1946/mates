import type { ChatSummary } from "../mates/data";

const isPinnedMate = (chat: ChatSummary) => chat.kind === "mate" && !!chat.pinnedAt;

function activityAt(chat: ChatSummary) {
  if (chat.preview?.at) return Date.parse(chat.preview.at);
  return chat.kind === "group" ? 0 : Date.parse(chat.updatedAt);
}

export function sortInboxChats(chats: ChatSummary[]) {
  return [...chats].sort((a, b) => {
    const aPinned = isPinnedMate(a);
    const bPinned = isPinnedMate(b);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    if (aPinned && bPinned) return Date.parse(a.pinnedAt!) - Date.parse(b.pinnedAt!);
    return activityAt(b) - activityAt(a);
  });
}
