import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";
import type { Memory } from "./memory.logic.ts";

/**
 * Your memories, from the API, changed the way the phone's Memory screen changes them
 * (GET /v1/memories, PATCH /v1/memories/:id, DELETE /v1/memories/:id, DELETE /v1/memories).
 *
 * The API can't bring a deleted memory back, so forgetting one hides it at once and deletes it on
 * the server only after FORGET_AFTER_MS; undo within that window simply cancels the delete.
 */

export const FORGET_AFTER_MS = 10_000;

type Served = { id: string; text: string; category: string; source: string; mateId: string | null; updatedAt: string };
type Link = { getToken: () => Promise<string | null>; client: QueryClient; key: readonly unknown[] };

/** Set by useMemories, so the plain functions below can reach the API as the signed-in user. */
let link: Link | null = null;
const pending = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
let hiddenVersion = 0;
const changed = () => {
  hiddenVersion++;
  for (const listener of listeners) listener();
};

const toMemory = (served: Served): Memory => ({ ...served, updatedAt: Date.parse(served.updatedAt) || Date.now() });

async function call(path: string, init?: RequestInit) {
  if (!link) throw new Error("Not signed in.");
  return read(await apiFetch(link.getToken, path, init), "Couldn’t save that. Try again.");
}

/** Changes the cached list at once, then saves; a failed save puts the server's version back. */
function change(update: (list: Memory[]) => Memory[], save: () => Promise<unknown>) {
  const current = link;
  if (!current) return;
  current.client.setQueryData<Memory[]>(current.key, (list) => update(list ?? []));
  void save()
    .catch((error) => console.warn("memory_save_failed", error instanceof Error ? error.message : error))
    .finally(() => void current.client.invalidateQueries({ queryKey: current.key }));
}

const json = (body: unknown): RequestInit => ({ method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const editMemory = (id: string, text: string) =>
  change((list) => list.map((memory) => (memory.id === id ? { ...memory, text, updatedAt: Date.now() } : memory)), () => call(`/v1/memories/${encodeURIComponent(id)}`, json({ text })));

/** Moves a mate's own note into the memories all your mates share. */
export const shareMemory = (id: string) =>
  change((list) => list.map((memory) => (memory.id === id ? { ...memory, mateId: null } : memory)), () => call(`/v1/memories/${encodeURIComponent(id)}`, json({ mateId: null })));

export function forgetMemory(id: string) {
  clearTimeout(pending.get(id));
  pending.set(id, setTimeout(() => {
    pending.delete(id);
    change((list) => list.filter((memory) => memory.id !== id), () => call(`/v1/memories/${encodeURIComponent(id)}`, { method: "DELETE" }));
    changed();
  }, FORGET_AFTER_MS));
  changed();
}

/** Undo: cancels a forget that hasn't reached the server yet. */
export function restoreMemory(memory: Memory) {
  clearTimeout(pending.get(memory.id));
  pending.delete(memory.id);
  changed();
}

export const forgetAllMemories = () => change(() => [], () => call("/v1/memories", { method: "DELETE" }));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useMemories(): Memory[] {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const key = ["memories", userId] as const;
  link = { getToken: () => getToken(), client, key };
  const query = useQuery({
    queryKey: key,
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => (await read<{ memories: Served[] }>(await apiFetch(() => getToken(), "/v1/memories", { signal }), "Couldn’t load your memories.")).memories.map(toMemory),
    refetchInterval: 60_000,
  });
  useSyncExternalStore(subscribe, () => hiddenVersion);
  return (query.data ?? []).filter((memory) => !pending.has(memory.id));
}
