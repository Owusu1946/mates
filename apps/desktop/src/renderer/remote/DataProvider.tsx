import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { focusManager, QueryClient, type Query } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { del, get, set } from "idb-keyval";
import { createContext, useContext, useState, type ReactNode } from "react";

const MAX_AGE = 24 * 60 * 60_000;

const CACHE_VERSION = "1";

const SAVED_CHATS = 10;

const shouldSave = (client: QueryClient) => (query: Query): boolean => {
  if (query.state.status !== "success") return false;
  if (query.queryKey[0] !== "thread") return true;
  const recent = client
    .getQueryCache()
    .findAll({ queryKey: ["thread"] })
    .filter((candidate) => candidate.state.status === "success")
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .slice(0, SAVED_CHATS);
  return recent.includes(query);
};

focusManager.setEventListener((onFocus) => {
  const focused = () => onFocus(true);
  const blurred = () => onFocus(false);
  window.addEventListener("focus", focused);
  window.addEventListener("blur", blurred);
  return () => {
    window.removeEventListener("focus", focused);
    window.removeEventListener("blur", blurred);
  };
});

type Forget = () => Promise<void>;
const ForgetContext = createContext<Forget>(async () => undefined);

export function DataProvider({ userId, surface, children }: { userId: string; surface?: string; children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { gcTime: MAX_AGE, retry: 2, refetchOnWindowFocus: true },
          mutations: { retry: false },
        },
      }),
  );
  const [persister] = useState(() =>
    createAsyncStoragePersister({
      key: surface ? `mates.cache.${surface}.${userId}` : `mates.cache.${userId}`,
      storage: { getItem: (key) => get<string>(key).then((value) => value ?? null), setItem: (key, value) => set(key, value), removeItem: (key) => del(key) },
      throttleTime: 1000,
    }),
  );
  const forget: Forget = async () => {
    await client.cancelQueries();
    client.clear();
    await persister.removeClient();
  };
  return (
    <PersistQueryClientProvider client={client} persistOptions={{ persister, maxAge: MAX_AGE, buster: CACHE_VERSION, dehydrateOptions: { shouldDehydrateQuery: shouldSave(client) } }}>
      <ForgetContext value={forget}>{children}</ForgetContext>
    </PersistQueryClientProvider>
  );
}

export const useForgetData = () => useContext(ForgetContext);
