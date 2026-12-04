import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";
import type { FriendGrants } from "../places/places.logic.ts";
import { toFriend, toPermissions, waitsOnYou, type ApiFriendActivity, type EmailInviteStatus, type FriendsBody } from "./friends.logic.ts";

/**
 * Friends whose mates work with yours, through the same routes the phone uses
 * (apps/mobile/src/friends/data.ts): the list with requests, what passed between your mates, and
 * every change, each refreshing the list when it lands.
 */

export const friendsKey = (userId: string | null | undefined) => ["friends", userId] as const;
const activityKey = (userId: string | null | undefined, friendId: string) => ["friend-activity", userId, friendId] as const;

export function useFriends() {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: friendsKey(userId),
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => read<FriendsBody>(await apiFetch(() => getToken(), "/v1/friends", { signal }), "Couldn’t load your friends."),
    refetchInterval: 60_000,
  });
  return {
    friends: (query.data?.friends ?? []).map(toFriend),
    requests: query.data?.requests ?? [],
    loading: !query.data && query.isPending,
    error: !query.data && query.error ? query.error.message : null,
  };
}

/** What passed between your mates and each friend's, newest first; one request per friend, shared with the page. */
export function useFriendNotes(friendIds: string[]) {
  const { userId, getToken } = useAuth();
  const results = useQueries({
    queries: friendIds.map((friendId) => ({
      queryKey: activityKey(userId, friendId),
      enabled: Boolean(userId),
      staleTime: 30_000,
      refetchInterval: 60_000,
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        (await read<{ items: ApiFriendActivity[] }>(await apiFetch(() => getToken(), `/v1/friends/${encodeURIComponent(friendId)}/activity`, { signal }), "Couldn’t load this.")).items,
    })),
  });
  return Object.fromEntries(friendIds.map((friendId, index) => [friendId, results[index]?.data ?? []]));
}

/** The sidebar's Friends count: requests to answer, and friends whose mate is waiting on yours. */
export function useFriendsBadge() {
  const { friends, requests } = useFriends();
  const notes = useFriendNotes(friends.map((friend) => friend.id));
  return requests.length + friends.filter((friend) => notes[friend.id]?.some(waitsOnYou)).length;
}

export function useFriendActions() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const call = async <T,>(path: string, init: RequestInit, fallback: string) => read<T>(await apiFetch(() => getToken(), path, init), fallback);
  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const refresh = () => client.invalidateQueries({ queryKey: friendsKey(userId) });
  /** Runs a change, then loads the list again whether or not it worked. */
  const settle = async <T,>(work: () => Promise<T>) => {
    try {
      return await work();
    } finally {
      await refresh();
    }
  };
  /** Shows a friend's change at once; the reload afterwards puts it right if the API said no. */
  const patchFriend = (friendId: string, change: (friend: FriendsBody["friends"][number]) => FriendsBody["friends"][number]) =>
    client.setQueryData<FriendsBody>(friendsKey(userId), (data) => data && { ...data, friends: data.friends.map((friend) => (friend.userId === friendId ? change(friend) : friend)) });

  return {
    inviteByEmail: (email: string) => settle(async () => (await call<{ status: EmailInviteStatus }>("/v1/friends/invites/email", json("POST", { email: email.trim() }), "Couldn’t send that.")).status),
    createLink: () => call<{ code: string; url: string; message: string }>("/v1/friends/invites", { method: "POST" }, "Couldn’t make an invite."),
    accept: (code: string) => settle(() => call<{ friendUserId: string; name: string }>(`/v1/friends/invites/${encodeURIComponent(code)}/accept`, { method: "POST" }, "Couldn’t connect.")),
    decline: (code: string) => settle(() => call(`/v1/friends/invites/${encodeURIComponent(code)}/decline`, { method: "POST" }, "Couldn’t do that.")),
    setGrants: (friendId: string, change: Partial<FriendGrants>) => {
      const permissions = toPermissions(change);
      patchFriend(friendId, (friend) => ({ ...friend, permissions: { ...friend.permissions, ...permissions } }));
      return settle(() => call(`/v1/friends/${encodeURIComponent(friendId)}`, json("PATCH", { permissions }), "Couldn’t save that."));
    },
    setNickname: (friendId: string, nickname: string) => {
      const value = nickname.trim() || null;
      patchFriend(friendId, (friend) => ({ ...friend, nickname: value, name: value ?? friend.ownName }));
      return settle(() => call(`/v1/friends/${encodeURIComponent(friendId)}`, json("PATCH", { nickname: value }), "Couldn’t save that."));
    },
    remove: (friendId: string) => settle(() => call(`/v1/friends/${encodeURIComponent(friendId)}`, { method: "DELETE" }, "Couldn’t remove them.")),
    block: (friendId: string) => settle(() => call(`/v1/friends/${encodeURIComponent(friendId)}/block`, { method: "POST" }, "Couldn’t block them.")),
  };
}
