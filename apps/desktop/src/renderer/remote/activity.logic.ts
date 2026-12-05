import type { ActivityStatus } from "../places/places.logic.ts";

/**
 * What mates did, from the API's feed (GET /v1/feed): one finding per piece of work, with its run's
 * status and the chat it came from, read the way the phone reads it (apps/mobile/app/(app)/feed.tsx).
 */

export type ApiFinding = { id: string; title: string; summary: string; readAt: string | null; createdAt: string; status: string; chatId: string | null };
export type ActivityItem = { id: string; mateId: string | null; chatId: string | null; title: string; status: ActivityStatus; at: number; result?: string; unread: boolean };

/** A run's status as the page shows it: queued and running are working, waiting needs you, stopped didn't finish. */
export function activityStatus(status: string): ActivityStatus {
  if (status === "queued" || status === "running") return "working";
  if (status === "waiting" || status === "needs_input") return "needsYou";
  if (status === "failed" || status === "cancelled") return "failed";
  return "done";
}

/** The mate behind a chat id the API made (mates.ts mateChatId: `mate_<mateId>`), or null for any other chat. */
export const mateIdOfChat = (chatId: string | null) => (chatId?.startsWith("mate_") ? chatId.slice("mate_".length) : null);

/** Who did the work in a chat: the sidebar's lead for it, else the mate its id names, else your lead mate. */
export function mateForChat(chatId: string | null, chats: { id: string; leadId: string }[], leadId: string | null): string | null {
  return (chatId && chats.find((chat) => chat.id === chatId)?.leadId) || mateIdOfChat(chatId) || leadId;
}

export function toActivity(finding: ApiFinding, mateOf: (chatId: string | null) => string | null): ActivityItem {
  return {
    id: finding.id,
    mateId: mateOf(finding.chatId),
    chatId: finding.chatId,
    title: finding.title,
    status: activityStatus(finding.status),
    at: new Date(finding.createdAt).getTime(),
    result: finding.summary.trim() || undefined,
    unread: !finding.readAt,
  };
}
