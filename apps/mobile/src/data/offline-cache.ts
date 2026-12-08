import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";


const PREFIX = "mates:cache:v1";
const MAX_HISTORIES = 10;
const MAX_ENTRY_CHARS = 200_000;
const HISTORY = "history:";
const HISTORY_INDEX = "history-index";

type Entry = { at: number; json: string };

let owner: string | null = null;
let hydration: Promise<void> | null = null;
let hydratedFor: string | null = null;
const memory = new Map<string, Entry>();

const storageKey = (userId: string, key: string) => `${PREFIX}:${userId}:${key}`;

export function hydrateCache(userId: string): Promise<void> {
  if (owner === userId && hydration) return hydration;
  owner = userId;
  hydratedFor = null;
  memory.clear();
  const prefix = storageKey(userId, "");
  hydration = AsyncStorage.getAllKeys()
    .then((keys) => AsyncStorage.multiGet(keys.filter((key) => key.startsWith(prefix))))
    .then((pairs) => {
      if (owner !== userId) return;
      for (const [key, raw] of pairs) {
        if (!raw) continue;
        try {
          memory.set(key.slice(prefix.length), JSON.parse(raw) as Entry);
        } catch {
          void AsyncStorage.removeItem(key).catch(() => undefined);
        }
      }
    })
    .catch(() => undefined)
    .finally(() => {
      if (owner === userId) hydratedFor = userId;
    });
  return hydration;
}

export function useCacheReady(userId: string | null) {
  const [ready, setReady] = useState(!!userId && hydratedFor === userId);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    void hydrateCache(userId).then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, [userId]);
  return ready;
}

export function readCache<T>(key: string): { data: T; at: number } | undefined {
  const entry = memory.get(key);
  if (!entry) return undefined;
  try {
    return { data: JSON.parse(entry.json) as T, at: entry.at };
  } catch {
    return undefined;
  }
}

export function writeCache(key: string, data: unknown): boolean {
  if (!owner) return false;
  const json = JSON.stringify(data);
  if (json.length > MAX_ENTRY_CHARS) return false;
  const previous = memory.get(key);
  const changed = previous?.json !== json;
  const entry: Entry = { at: Date.now(), json };
  memory.set(key, entry);
  if (changed) void AsyncStorage.setItem(storageKey(owner, key), JSON.stringify(entry)).catch(() => undefined);
  return changed;
}

export function writeHistoryCache(chatId: string, data: unknown): boolean {
  if (!owner) return false;
  const userId = owner;
  const changed = writeCache(HISTORY + chatId, data);
  const recent = readCache<string[]>(HISTORY_INDEX)?.data ?? [];
  const next = [chatId, ...recent.filter((id) => id !== chatId)];
  const dropped = next.splice(MAX_HISTORIES);
  if (next.join() !== recent.join()) writeCache(HISTORY_INDEX, next);
  for (const id of dropped) {
    memory.delete(HISTORY + id);
    void AsyncStorage.removeItem(storageKey(userId, HISTORY + id)).catch(() => undefined);
  }
  return changed;
}

export const readHistoryCache = <T,>(chatId: string) => readCache<T>(HISTORY + chatId)?.data;

export async function clearCache(userId: string) {
  if (owner === userId) {
    memory.clear();
    owner = null;
    hydration = null;
    hydratedFor = null;
  }
  const prefix = storageKey(userId, "");
  const keys = (await AsyncStorage.getAllKeys().catch(() => [] as readonly string[])).filter((key) => key.startsWith(prefix));
  if (keys.length) await AsyncStorage.multiRemove(keys).catch(() => undefined);
}
