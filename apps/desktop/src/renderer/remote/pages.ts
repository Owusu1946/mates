import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { apiFetch, ensureOk, read, type GetToken } from "../lib/api.ts";

/**
 * A live page the mate wrote (apps/api/src/page-apps.ts): where its current version is served
 * (signed for you, the same all day, so the browser keeps it) and how it starts. Read once and
 * kept for 30 seconds; a change the mate makes comes with a new card, which asks again.
 */

export type AppUses = { uses: ("state" | "apps")[]; apps: { app: string; tools: string[] }[] };
export type AppPageView = { pageId: string; version: number; title: string; height: number | null; uses: AppUses; doc: string };

export function useAppPage(pageId: string) {
  const { userId, getToken } = useAuth();
  return useQuery({
    queryKey: ["page-app", userId, pageId],
    queryFn: async ({ signal }) => read<AppPageView>(await apiFetch(() => getToken(), `/v1/pages/${encodeURIComponent(pageId)}/app`, { signal }), "Couldn’t load the page."),
    enabled: Boolean(userId && pageId),
    staleTime: 30_000,
  });
}

/** The page's full address: the API's origin and its signed path. */
export const docUrl = (view: AppPageView) => new URL(view.doc, import.meta.env.VITE_API_URL).href;

const pagePath = (pageId: string) => `/v1/pages/${encodeURIComponent(pageId)}`;
const json = (body: unknown): RequestInit => ({ method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** What the page saves and tells the mate, through the API, as you. */
export function pageCalls(getToken: GetToken, pageId: string) {
  return {
    getState: async (key: string) => (await read<{ value?: unknown }>(await apiFetch(getToken, `${pagePath(pageId)}/state?key=${encodeURIComponent(key)}`), "Couldn’t read that.")).value,
    stateKeys: async () => (await read<{ keys: string[] }>(await apiFetch(getToken, `${pagePath(pageId)}/state`), "Couldn’t read that.")).keys,
    setState: async (key: string, value: unknown) => void (await ensureOk(await apiFetch(getToken, `${pagePath(pageId)}/state`, json(value === undefined ? { key } : { key, value })), "Couldn’t save that.")),
    setContext: async (text: string) => void (await ensureOk(await apiFetch(getToken, `${pagePath(pageId)}/context`, json({ text })), "Couldn’t tell the mate.")),
  };
}
