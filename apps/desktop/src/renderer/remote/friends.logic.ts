import type { FriendGrants, InviteCheck } from "../places/places.logic.ts";

/**
 * Friends as the API sends them (GET /v1/friends, /v1/friends/:userId/activity), read the way the
 * phone reads them (apps/mobile/src/friends/data.ts and app/(app)/friend.tsx). The API doesn't say
 * which mate a friend has, or their email, so the page doesn't show either.
 */

/** What a friend's mate may do with yours without asking, by the API's names. */
export type ApiPermissions = { freeTimes: boolean; messages: boolean; answers: boolean };
/** `name` is what you call them: your nickname, else their own name (`ownName`). */
export type ApiFriend = { userId: string; name: string; ownName: string; nickname: string | null; permissions: ApiPermissions; since: string };
export type ApiFriendRequest = { code: string; name: string; at: string };
export type FriendsBody = { friends: ApiFriend[]; requests: ApiFriendRequest[]; sent: ApiFriendRequest[] };
export type ApiFriendActivity = {
  id: string;
  direction: "sent" | "received";
  kind: "tell" | "ask" | "find_time";
  text: string;
  status: string;
  answer: { text: string; by: "mate" | "person" } | null;
  /** Your mate answered their mate on its own, from your permissions. */
  sharedByYourMate: boolean;
  at: string;
  name: string;
};
export type EmailInviteStatus = "sent" | "not_found" | "already_friends" | "self" | "already_sent";

export type Friend = { id: string; name: string; ownName: string; nickname: string; since: number; grants: FriendGrants };
/** One exchange between your mates: what happened, how it ended, and whether it waits on you. */
export type FriendNote = { id: string; at: number; text: string; detail: string | null; waiting: boolean };

/** The API's permissions under the page's names: free times, updates (messages), answers. */
export const toGrants = (permissions: ApiPermissions): FriendGrants => ({ freeTime: permissions.freeTimes, updates: permissions.messages, answers: permissions.answers });

/** A change to the page's switches, under the API's names; switches left out keep their value. */
export function toPermissions(change: Partial<FriendGrants>): Partial<ApiPermissions> {
  return {
    ...(change.freeTime !== undefined ? { freeTimes: change.freeTime } : {}),
    ...(change.updates !== undefined ? { messages: change.updates } : {}),
    ...(change.answers !== undefined ? { answers: change.answers } : {}),
  };
}

export function toFriend(friend: ApiFriend): Friend {
  return { id: friend.userId, name: friend.name, ownName: friend.ownName, nickname: friend.nickname ?? "", since: new Date(friend.since).getTime(), grants: toGrants(friend.permissions) };
}

/** Their mate asked yours something and it's still waiting on you. */
export const waitsOnYou = (item: ApiFriendActivity) => item.direction === "received" && item.kind !== "tell" && item.status === "waiting" && !item.answer;

/** The phone's words for one exchange: what was asked or told, then the answer or how it ended. */
export function toNote(item: ApiFriendActivity): FriendNote {
  const text =
    item.kind === "find_time" ? (item.direction === "sent" ? `You asked to find a time: ${item.text}` : `${item.name}’s mate asked to find a time: ${item.text}`)
    : item.direction === "sent" ? (item.kind === "tell" ? `You told ${item.name}: ${item.text}` : `You asked: ${item.text}`)
    : item.kind === "tell" ? `${item.name}’s mate: ${item.text}`
    : `${item.name}’s mate asked: ${item.text}`;
  const detail =
    item.answer ? `${item.direction === "received" ? (item.sharedByYourMate ? "Your mate shared" : "You answered") : item.answer.by === "person" ? `${item.name} said` : `${item.name}’s mate said`}: ${item.answer.text}`
    : item.kind === "tell" ? null
    : item.kind === "find_time" && item.status === "answered" ? "Booked"
    : item.status === "waiting" ? "Waiting for an answer"
    : item.status === "declined" ? "Passed"
    : item.status === "expired" ? "No answer"
    : "Cancelled";
  return { id: item.id, at: new Date(item.at).getTime(), text, detail, waiting: waitsOnYou(item) };
}

const INVITE_CHECK: Record<EmailInviteStatus, InviteCheck> = { sent: "ok", not_found: "notOnMates", already_friends: "friends", self: "yourself", already_sent: "asked" };

/** What the API said about an email invite, as the page's message for it. */
export const inviteCheck = (status: EmailInviteStatus): InviteCheck => INVITE_CHECK[status];
