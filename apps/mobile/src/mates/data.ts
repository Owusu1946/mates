import { useAuth } from "@clerk/expo";
import { useAuiState } from "@assistant-ui/react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { createApiClient } from "../data/api";
import { readCache, writeCache } from "../data/offline-cache";
import { writeShareMates } from "../share/shared-context";

export type Gradient = [string, string, string];
/** `shape` is the mascot silhouette (see SHAPE_NAMES in @muse-clone/mascot); older payloads may lack it. */
export type MateSummary = { id: string; name: string; role: string; color: string; shape?: string; gradient: Gradient };
/** `setupAt` is null for a lead mate whose setup screen is still due. */
export type Mate = MateSummary & { roleDescription: string; isDefault: boolean; chatId: string; setupAt?: string | null };
export type Group = { chatId: string; name: string; mateIds: string[]; leaderMateId: string | null };
export type Presets = { palette: { key: string; gradient: Gradient }[]; roles: { key: string; label: string; brief: string }[]; shapes?: string[]; dayNames?: string[] };
export type ChatSummary = {
  id: string;
  title: string;
  kind: "legacy" | "mate" | "group" | "routine";
  updatedAt: string;
  /** Set only for pinned direct mate chats; older cached entries may not have it yet. */
  pinnedAt?: string | null;
  mate: MateSummary | null;
  members: MateSummary[];
  /** Added with direct-chat collaboration; optional for cached payloads from older app sessions. */
  collaborators?: MateSummary[];
  leaderMateId: string | null;
  preview: { from: string; text: string; at: string } | null;
};
/** Leave `shape` out to let the server pick one at random. */
export type MateInput = { name: string; role: string; roleDescription: string; color: string; shape?: string };
export type GroupInput = { name: string; mateIds: string[]; leaderMateId?: string };
type MatesData = { mates: Mate[]; groups: Group[]; presets: Presets };
export type MateNotificationSettings = {
  mateId: string;
  mode: "normal" | "urgent_only" | "off";
  quietStart: string;
  quietEnd: string;
  timezone: string;
};

/** Cooper's original look; used until mates load. */
export const DEFAULT_GRADIENT: Gradient = ["#e5c59e", "#d27e41", "#9A3412"];

async function read<T>(response: { ok: boolean; json(): Promise<unknown> }, fallback: string): Promise<T> {
  const body = (await response.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!response.ok || !body) throw new Error(body?.error?.message ?? fallback);
  return body;
}

/** Starts a query from its device copy (if any), dated so it still refreshes once stale. */
function fromCache<T>(key: string) {
  const entry = readCache<T>(key);
  return entry ? { initialData: entry.data, initialDataUpdatedAt: entry.at } : {};
}

function useApi() {
  const { getToken } = useAuth();
  return useMemo(() => createApiClient(getToken), [getToken]);
}

/** Mates, groups and the presets for creating them, all from the server. */
export function useMates() {
  const api = useApi();
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["mates", userId],
    queryFn: async () => {
      const data = await read<MatesData>(await api.v1.mates.$get(), "Couldn’t load your mates.");
      writeCache("mates", data);
      if (userId) writeShareMates(userId, data.mates.map(({ id, name, chatId }) => ({ id, name, chatId })));
      return data;
    },
    staleTime: 60_000,
    ...fromCache<MatesData>("mates"),
  });
}

/** Every chat with who it's with and its newest message, for the sidebar and the header. */
export function useChats() {
  const api = useApi();
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["chats", userId],
    queryFn: async () => {
      const { chats } = await read<{ chats: ChatSummary[] }>(await api.v1.chats.$get(), "Couldn’t load your chats.");
      writeCache("chats", chats);
      return chats;
    },
    staleTime: 15_000,
    ...fromCache<ChatSummary[]>("chats"),
  });
}

/**
 * Who the open chat is with, from the sidebar's data. A chat that isn't in the list yet (created
 * moments ago, e.g. by a mate) triggers one refresh, so it never stays shown as the lead mate.
 */
export function useCurrentChat() {
  const remoteId = useAuiState((state) => state.threadListItem.remoteId);
  const chats = useChats();
  const chat = useMemo(() => chats.data?.find((item) => item.id === remoteId) ?? null, [chats.data, remoteId]);
  const refreshed = useRef<string | null>(null);
  const missing = !!remoteId && !!chats.data && !chat;
  useEffect(() => {
    if (!missing || refreshed.current === remoteId || chats.isFetching) return;
    refreshed.current = remoteId ?? null;
    void chats.refetch();
  }, [missing, remoteId, chats]);
  return chat;
}

/** The open thread's own title, for a chat the list hasn't caught up with yet. */
export function useThreadTitle() {
  const remoteId = useAuiState((state) => state.threadListItem.remoteId);
  const title = useAuiState((state) => state.threadListItem.title);
  return remoteId ? title || null : null;
}

/** The lead mate's name, for text that names the user's assistant; "Mates" until mates load. */
export function useLeaderName() {
  const mates = useMates();
  return mates.data?.mates.find((mate) => mate.isDefault)?.name ?? "Mates";
}

/** Who the open chat is with: its mate, a group's leader, otherwise the lead mate. */
export function useMateName() {
  const chat = useCurrentChat();
  const leader = useLeaderName();
  const title = useThreadTitle();
  if (!chat && title) return title;
  if (chat?.kind === "mate") return chat.mate?.name ?? chat.title;
  if (chat?.kind === "group") return chat.members.find((member) => member.id === chat.leaderMateId)?.name ?? chat.title;
  return leader;
}

export function useMateActions() {
  const api = useApi();
  const { userId } = useAuth();
  const client = useQueryClient();
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ["mates"] }), client.invalidateQueries({ queryKey: ["chats"] })]);
  const after = <T,>(work: () => Promise<T>) => async () => {
    const result = await work();
    await refresh();
    return result;
  };
  return {
    createMate: useMutation({
      mutationFn: (input: MateInput) => after(async () => (await read<{ mate: Mate }>(await api.v1.mates.$post({ json: input as never }), "Couldn’t create your mate.")).mate)(),
    }),
    updateMate: useMutation({
      mutationFn: ({ id, ...input }: Partial<MateInput> & { id: string }) =>
        after(async () => (await read<{ mate: Mate }>(await api.v1.mates[":id"].$patch({ param: { id }, json: input as never }), "Couldn’t save your mate.")).mate)(),
    }),
    setupLeader: useMutation({
      mutationFn: (input: { name: string; shape: string; color: string }) =>
        after(async () => (await read<{ mate: Mate }>(await api.v1.leader.$post({ json: input as never }), "Couldn’t save your mate.")).mate)(),
    }),
    deleteMate: useMutation({
      mutationFn: (id: string) => after(async () => read(await api.v1.mates[":id"].$delete({ param: { id } }), "Couldn’t remove this mate."))(),
    }),
    createGroup: useMutation({
      mutationFn: (input: GroupInput) => after(async () => (await read<{ group: Group }>(await api.v1.groups.$post({ json: input }), "Couldn’t create the group.")).group)(),
    }),
    updateGroup: useMutation({
      mutationFn: ({ chatId, ...input }: Partial<GroupInput> & { chatId: string }) =>
        after(async () => (await read<{ group: Group }>(await api.v1.groups[":chatId"].$patch({ param: { chatId }, json: input }), "Couldn’t save the group.")).group)(),
    }),
    deleteGroup: useMutation({
      mutationFn: (chatId: string) => after(async () => read(await api.v1.groups[":chatId"].$delete({ param: { chatId } }), "Couldn’t delete the group."))(),
    }),
    setCollaborators: useMutation({
      mutationFn: ({ chatId, mateIds }: { chatId: string; mateIds: string[] }) =>
        after(async () => read<{ mateIds: string[] }>(await api.v1.chats[":id"].collaborators.$put({ param: { id: chatId }, json: { mateIds } }), "Couldn’t update this chat."))(),
    }),
    setChatPinned: useMutation({
      mutationFn: async ({ chatId, pinned }: { chatId: string; pinned: boolean }) =>
        read<{ pinnedAt: string | null }>(await api.v1.chats[":id"].pin.$put({ param: { id: chatId }, json: { pinned } }), "Couldn’t update this pin."),
      onMutate: async ({ chatId, pinned }) => {
        const queryKey = ["chats", userId] as const;
        await client.cancelQueries({ queryKey });
        const previous = client.getQueryData<ChatSummary[]>(queryKey);
        client.setQueryData<ChatSummary[]>(queryKey, (current) => current?.map((chat) => chat.id === chatId
          ? { ...chat, pinnedAt: pinned ? new Date().toISOString() : null }
          : chat));
        return { queryKey, previous };
      },
      onError: (_error, _input, context) => {
        if (context?.previous) client.setQueryData(context.queryKey, context.previous);
      },
      onSuccess: ({ pinnedAt }, { chatId }, context) => {
        const queryKey = context?.queryKey ?? ["chats", userId];
        client.setQueryData<ChatSummary[]>(queryKey, (current) => current?.map((chat) => chat.id === chatId ? { ...chat, pinnedAt } : chat));
      },
      onSettled: () => client.invalidateQueries({ queryKey: ["chats", userId] }),
    }),
    refresh,
  };
}

/** Notification policy for a single mate, including the user's current device timezone. */
export function useMateNotificationSettings(mateId: string) {
  const api = useApi();
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["mate-notification-settings", userId, mateId],
    enabled: !!userId && !!mateId,
    queryFn: async () => (await read<{ settings: MateNotificationSettings }>(
      await api.v1.mates[":id"]["notification-settings"].$get({ param: { id: mateId } }),
      "Couldn’t load notification settings.",
    )).settings,
  });
}

/** Saves a mate's notification policy and refreshes the matching settings cache. */
export function useSaveMateNotificationSettings() {
  const api = useApi();
  const { userId } = useAuth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ mateId, settings }: { mateId: string; settings: Pick<MateNotificationSettings, "mode" | "quietStart" | "quietEnd"> }) =>
      (await read<{ settings: MateNotificationSettings }>(
        await api.v1.mates[":id"]["notification-settings"].$put({ param: { id: mateId }, json: settings as never }),
        "Couldn’t save notification settings.",
      )).settings,
    onSuccess: (settings) => client.setQueryData(["mate-notification-settings", userId, settings.mateId], settings),
  });
}
