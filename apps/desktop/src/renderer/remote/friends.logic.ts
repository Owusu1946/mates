import type { FriendGrants, InviteCheck } from "../places/places.logic.ts";


export type ApiPermissions = { freeTimes: boolean; messages: boolean; answers: boolean };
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
  sharedByYourMate: boolean;
  at: string;
  name: string;
};
export type EmailInviteStatus = "sent" | "not_found" | "already_friends" | "self" | "already_sent";

export type Friend = { id: string; name: string; ownName: string; nickname: string; since: number; grants: FriendGrants };
export type FriendNote = { id: string; at: number; text: string; detail: string | null; waiting: boolean };

export const toGrants = (permissions: ApiPermissions): FriendGrants => ({ freeTime: permissions.freeTimes, updates: permissions.messages, answers: permissions.answers });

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

export const waitsOnYou = (item: ApiFriendActivity) => item.direction === "received" && item.kind !== "tell" && item.status === "waiting" && !item.answer;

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

export const inviteCheck = (status: EmailInviteStatus): InviteCheck => INVITE_CHECK[status];
