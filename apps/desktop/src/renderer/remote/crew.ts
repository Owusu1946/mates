import { useAuth } from "../auth/account.ts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Mate } from "../data/sampleCrew.ts";
import { roleInput, toCrew, type ApiChatsBody, type ApiMate, type ApiMatesBody, type Crew } from "../data/toDesktop.logic.ts";
import { isUnread } from "../data/unread.logic.ts";
import { read, useApi } from "../lib/api.ts";
import { markChatSeen, useSeen } from "./seen.ts";

export const matesKey = (userId: string | null | undefined) => ["mates", userId] as const;
export const chatsKey = (userId: string | null | undefined) => ["chats", userId] as const;

export type CrewState = {
  crew: Crew | null;
  loading: boolean;
  error: string | null;
  unread: Record<string, boolean>;
  markSeen: (chatId: string) => void;
  refresh: () => void;
};

export function useCrew(): CrewState {
  const { userId } = useAuth();
  const api = useApi();
  const client = useQueryClient();
  const mates = useQuery({
    queryKey: matesKey(userId),
    queryFn: async () => read<ApiMatesBody>(await api.v1.mates.$get(), "Couldn’t load your mates."),
    staleTime: 60_000,
    enabled: Boolean(userId),
  });
  const chats = useQuery({
    queryKey: chatsKey(userId),
    queryFn: async () => read<ApiChatsBody>(await api.v1.chats.$get(), "Couldn’t load your chats."),
    staleTime: 15_000,
    refetchInterval: 30_000,
    enabled: Boolean(userId),
  });
  const seen = useSeen(userId ?? "");
  const crew = mates.data ? toCrew(mates.data, chats.data, new Date()) : null;
  const unread = Object.fromEntries((crew ? [...crew.chats, ...crew.earlier] : []).map((chat) => [chat.id, isUnread(chat, seen)]));
  return {
    crew,
    loading: !mates.data && mates.isPending,
    error: !mates.data && mates.error ? mates.error.message : null,
    unread,
    markSeen: (chatId) => userId && markChatSeen(userId, chatId),
    refresh: () => void client.invalidateQueries({ queryKey: ["mates"] }).then(() => client.invalidateQueries({ queryKey: ["chats"] })),
  };
}

export type MateInput = { name: string; role: string; shape: Mate["shape"]; color: Mate["color"] };
export type GroupInput = { title: string; mateIds: string[]; leadId?: string };

export function useCrewActions() {
  const { userId } = useAuth();
  const api = useApi();
  const client = useQueryClient();
  const roles = () => client.getQueryData<ApiMatesBody>(matesKey(userId))?.presets.roles ?? [];
  const reload = () => Promise.all([client.invalidateQueries({ queryKey: ["mates"] }), client.invalidateQueries({ queryKey: ["chats"] })]);
  const attempt = async <T,>(work: () => Promise<T>): Promise<{ value: T; error: null } | { value: null; error: string }> => {
    try {
      return { value: await work(), error: null };
    } catch (cause) {
      return { value: null, error: cause instanceof Error ? cause.message : "Something went wrong. Please try again." };
    }
  };

  async function createMate(input: MateInput) {
    const result = await attempt(async () => {
      const body = await read<{ mate: ApiMate }>(await api.v1.mates.$post({ json: { name: input.name, ...roleInput(input.role, roles()), color: input.color, shape: input.shape } as never }), "Couldn’t make that mate.");
      return body.mate.chatId;
    });
    await reload();
    return result;
  }

  async function updateMate(id: string, input: MateInput) {
    const key = matesKey(userId);
    const before = client.getQueryData<ApiMatesBody>(key);
    const role = roleInput(input.role, roles());
    if (before) client.setQueryData<ApiMatesBody>(key, { ...before, mates: before.mates.map((mate) => (mate.id === id ? { ...mate, name: input.name, color: input.color, shape: input.shape, ...role } : mate)) });
    const result = await attempt(async () => read(await api.v1.mates[":id"].$patch({ param: { id }, json: { name: input.name, ...role, color: input.color, shape: input.shape } as never }), "Couldn’t save that mate."));
    if (result.error && before) client.setQueryData(key, before);
    await reload();
    return result.error;
  }

  async function createGroup(input: GroupInput) {
    const result = await attempt(async () => {
      const body = await read<{ group: { chatId: string } }>(await api.v1.groups.$post({ json: { name: input.title, mateIds: input.mateIds, leaderMateId: input.leadId ?? input.mateIds[0] } }), "Couldn’t make that group.");
      return body.group.chatId;
    });
    await reload();
    return result;
  }

  async function updateGroup(chatId: string, input: GroupInput) {
    const key = matesKey(userId);
    const before = client.getQueryData<ApiMatesBody>(key);
    if (before) client.setQueryData<ApiMatesBody>(key, { ...before, groups: before.groups.map((group) => (group.chatId === chatId ? { ...group, name: input.title, mateIds: input.mateIds, leaderMateId: input.leadId ?? group.leaderMateId } : group)) });
    const result = await attempt(async () => read(await api.v1.groups[":chatId"].$patch({ param: { chatId }, json: { name: input.title, mateIds: input.mateIds, ...(input.leadId ? { leaderMateId: input.leadId } : {}) } }), "Couldn’t save that group."));
    if (result.error && before) client.setQueryData(key, before);
    await reload();
    return result.error;
  }

  return { createMate, updateMate, createGroup, updateGroup };
}
