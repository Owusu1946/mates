import type { ActivityStatus } from "../places/places.logic.ts";


export type ApiFinding = { id: string; title: string; summary: string; readAt: string | null; createdAt: string; status: string; chatId: string | null };
export type ActivityItem = { id: string; mateId: string | null; chatId: string | null; title: string; status: ActivityStatus; at: number; result?: string; unread: boolean };

export function activityStatus(status: string): ActivityStatus {
  if (status === "queued" || status === "running") return "working";
  if (status === "waiting" || status === "needs_input") return "needsYou";
  if (status === "failed" || status === "cancelled") return "failed";
  return "done";
}

export const mateIdOfChat = (chatId: string | null) => (chatId?.startsWith("mate_") ? chatId.slice("mate_".length) : null);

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
