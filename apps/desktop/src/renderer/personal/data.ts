import { usePendingMemoryIds } from "../settings/memories.ts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";

export type ContextNote = { id: string; text: string; category: string; mateId: string | null; updatedAt: string };
export type MemorySettings = { memoryEnabled: boolean; autoMemory: boolean; historyRecall: boolean };
export type Moment = { id: string; chatId: string; title: string; role: string; text: string; createdAt: string };
export type WorkRun = {
  id: string;
  title: string;
  chatId: string | null;
  status: string;
  cancelRequested: boolean;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};
export type Reminder = { id: string; title: string; body: string | null; chatId: string | null; remindAt: string };
export type Watch = {
  id: string;
  title: string;
  chatId: string | null;
  mateId: string | null;
  status: string;
  version: number;
  condition: string;
  nextCheckAt: string | null;
};

export function usePersonalMemory() {
  const hidden = usePendingMemoryIds();
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const key = ["personal-memory", userId] as const;
  const query = useQuery({
    queryKey: key,
    enabled: Boolean(userId),
    queryFn: async ({ signal }) =>
      read<{ memories: ContextNote[]; settings: MemorySettings }>(
        await apiFetch(() => getToken(), "/v1/memories", { signal }),
        "Couldn’t load your context.",
      ),
    refetchInterval: 60_000,
  });
  const change = async (path: string, method: string, body?: unknown) => {
    await read(
      await apiFetch(() => getToken(), path, {
        method,
        ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
      }),
      "Couldn’t save that. Try again.",
    );
    await Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: ["memories", userId] })]);
  };
  return {
    notes: (query.data?.memories ?? []).filter((note) => !hidden.has(note.id)),
    settings: query.data?.settings,
    loading: query.isPending,
    error: query.error?.message ?? null,
    retry: () => void query.refetch(),
    save: (text: string, category: string, id?: string) =>
      change(id ? `/v1/memories/${encodeURIComponent(id)}` : "/v1/memories", id ? "PATCH" : "POST", { text, category }),
    remove: (id: string) => change(`/v1/memories/${encodeURIComponent(id)}`, "DELETE"),
    configure: (settings: Partial<MemorySettings>) => change("/v1/memory-settings", "PATCH", settings),
  };
}

export function useMoments(query: string, open: boolean) {
  const { userId, getToken } = useAuth();
  return useQuery({
    queryKey: ["conversation-history", userId, query],
    enabled: open && Boolean(userId),
    queryFn: async ({ signal }) =>
      (
        await read<{ moments: Moment[] }>(
          await apiFetch(() => getToken(), `/v1/conversation-history?q=${encodeURIComponent(query)}`, { signal }),
          "Couldn’t look back through your conversations.",
        )
      ).moments,
  });
}

export function useHandling() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const runs = useQuery({
    queryKey: ["handling-runs", userId],
    enabled: Boolean(userId),
    queryFn: async ({ signal }) =>
      (await read<{ runs: WorkRun[] }>(await apiFetch(() => getToken(), "/v1/runs", { signal }), "Couldn’t load ongoing work.")).runs,
    refetchInterval: 10_000,
  });
  const reminders = useQuery({
    queryKey: ["handling-reminders", userId],
    enabled: Boolean(userId),
    queryFn: async ({ signal }) =>
      (await read<{ reminders: Reminder[] }>(await apiFetch(() => getToken(), "/v1/reminders", { signal }), "Couldn’t load reminders."))
        .reminders,
    refetchInterval: 30_000,
  });
  const watches = useQuery({
    queryKey: ["handling-watches", userId],
    enabled: Boolean(userId),
    queryFn: async ({ signal }) =>
      (
        await read<{
          watches: {
            watch?: { watchId: string; title: string; condition: string; status: string; version: number };
            chatId?: string | null;
            mateId?: string | null;
            nextCheckAt?: string | null;
          }[];
        }>(await apiFetch(() => getToken(), "/v1/watches", { signal }), "Couldn’t load watches.")
      ).watches.flatMap((card): Watch[] =>
        card.watch
          ? [
              {
                ...card.watch,
                id: card.watch.watchId,
                chatId: card.chatId ?? null,
                mateId: card.mateId ?? null,
                nextCheckAt: card.nextCheckAt ?? null,
              },
            ]
          : [],
      ),
    refetchInterval: 30_000,
  });
  const change = async (path: string, body?: unknown) => {
    try {
      await read(
        await apiFetch(() => getToken(), path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body ?? {}),
        }),
        "Couldn’t update this work. Try again.",
      );
    } finally {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["handling-runs", userId] }),
        client.invalidateQueries({ queryKey: ["handling-reminders", userId] }),
        client.invalidateQueries({ queryKey: ["handling-watches", userId] }),
        client.invalidateQueries({ queryKey: ["chats", userId] }),
        client.invalidateQueries({ queryKey: ["findings", userId] }),
      ]);
    }
  };
  return { runs, reminders, watches, change };
}
