import { useAuth } from "../auth/account.ts";
import { branchTo, cleanMessage, headOf, leafUnder, planMerge, rootPage, type StoredItem } from "@muse-clone/client-core";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toRows } from "../data/messages.logic.ts";
import { emptyThread, type Thread } from "../data/threadEdit.logic.ts";
import type { Message } from "../data/sampleCrew.ts";
import { read, useApi, type ApiClient } from "../lib/api.ts";
import { streamingReplies } from "./liveRuns.ts";


const PAGE = 50;

export const threadKey = (userId: string | null | undefined, chatId: string) => ["thread", userId, chatId] as const;

type Page = { items: StoredItem[]; headId: string | null; hasMore: boolean; live: string[]; realParents: Map<string, string | null> };

async function fetchPage(api: ApiClient, chatId: string, before?: string): Promise<Page> {
  const response = await api.v1.chats[":id"].messages.$get({ param: { id: chatId }, query: { limit: PAGE, ...(before ? { before } : {}) } });
  if (response.status === 404) return { items: [], headId: null, hasMore: false, live: [], realParents: new Map() };
  const body = await read<{ messages?: { parentId: string | null; message: unknown }[]; hasMore?: boolean; headId?: string | null }>(response, "Couldn’t load this chat.");
  const live: string[] = [];
  const items = (body.messages ?? []).flatMap((row): StoredItem[] => {
    const cleaned = cleanMessage(row.message);
    if (!cleaned) return [];
    if (cleaned.live) live.push(cleaned.message.id);
    return [{ message: cleaned.message, parentId: row.parentId ?? null }];
  });
  return { items, headId: body.headId ?? headOf(items), hasMore: Boolean(body.hasMore), live, realParents: new Map(items.map((item) => [item.message.id, item.parentId])) };
}

export function updateThread(client: QueryClient, key: readonly unknown[], change: (thread: Thread) => Thread) {
  client.setQueryData<Thread>(key, (thread) => change(thread ?? emptyThread()));
}

function mergeNewest(held: Thread | undefined, fetched: Page): Thread {
  const streaming = held ? held.items.filter((item) => streamingReplies.has(item.message.id)).map((item) => item.message.id) : [];
  const page = streaming.length ? { ...fetched, items: fetched.items.filter((item) => !streaming.includes(item.message.id)), live: [...new Set([...fetched.live, ...streaming])] } : fetched;
  if (!held || !held.items.length) return { items: rootPage(page.items), headId: page.headId, hasMore: page.hasMore, live: page.live };
  const plan = planMerge({ headId: held.headId, messages: held.items }, page.items, { realParents: page.realParents, serverHead: page.headId });
  if (!plan) return { ...held, live: page.live };
  if (!plan.connected) return { items: rootPage(page.items), headId: page.headId, hasMore: page.hasMore, live: page.live };
  return { items: plan.messages, headId: plan.headId, hasMore: held.hasMore, live: page.live };
}

export type { Thread };

export type ThreadState = {
  rows: Message[];
  thread: Thread | undefined;
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadingEarlier: boolean;
  earlierError: string | null;
  loadEarlier: () => void;
  retryEarlier: () => void;
  showVersion: (storedId: string) => void;
  refresh: () => void;
};

export function useThread(chatId: string, defaultAuthor: string): ThreadState {
  const { userId } = useAuth();
  const api = useApi();
  const client = useQueryClient();
  const key = threadKey(userId, chatId);
  const blockedCursor = useRef<string | null>(null);
  const loadingFor = useRef<string | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [earlierError, setEarlierError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => mergeNewest(client.getQueryData<Thread>(key), await fetchPage(api, chatId)),
    staleTime: 10_000,
    gcTime: 30 * 60_000,
    enabled: Boolean(userId),
  });
  const thread = query.data;

  async function loadEarlier(retry = false) {
    const top = thread && branchTo(thread.items, thread.headId)[0]?.message.id;
    if (!top || !thread?.hasMore || loadingFor.current === chatId) return;
    const cursor = `${chatId}:${top}`;
    if (blockedCursor.current === cursor && !retry) return;
    blockedCursor.current = null;
    loadingFor.current = chatId;
    setLoadingEarlier(true);
    setEarlierError(null);
    try {
      const page = await fetchPage(api, chatId, top);
      let advanced = false;
      updateThread(client, key, (held) => {
        const plan = planMerge({ headId: held.headId, messages: held.items }, page.items, { realParents: page.realParents, keepHead: true });
        const items = plan?.messages ?? held.items;
        advanced = branchTo(items, held.headId)[0]?.message.id !== top;
        return { ...held, items, hasMore: page.hasMore };
      });
      if (page.hasMore && !advanced) {
        blockedCursor.current = cursor;
        setEarlierError("Earlier history did not advance. Search is incomplete.");
      }
    } catch (cause) {
      blockedCursor.current = cursor;
      setEarlierError(cause instanceof Error ? cause.message : "Couldn’t load earlier messages.");
    } finally {
      if (loadingFor.current === chatId) loadingFor.current = null;
      setLoadingEarlier(false);
    }
  }

  return {
    rows: thread ? toRows(thread.items, thread.headId, { defaultAuthor, live: new Set(thread.live), now: new Date() }) : [],
    thread,
    loading: !thread && query.isPending,
    error: !thread && query.error ? query.error.message : null,
    hasMore: Boolean(thread?.hasMore),
    loadingEarlier,
    earlierError,
    loadEarlier: () => void loadEarlier(),
    retryEarlier: () => void loadEarlier(true),
    showVersion: (storedId) => updateThread(client, key, (held) => ({ ...held, headId: leafUnder(held.items, storedId) })),
    refresh: () => void client.invalidateQueries({ queryKey: key }),
  };
}
