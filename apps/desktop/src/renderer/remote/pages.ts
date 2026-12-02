import type { AppUse } from "@muse-clone/pages";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { apiFetch, ensureOk, read, type GetToken } from "../lib/api.ts";

/**
 * A live page the mate wrote (apps/api/src/page-apps.ts): where its current version is served
 * (signed for you, the same all day, so the browser keeps it) and how it starts. Read once and
 * kept for 30 seconds; a change the mate makes comes with a new card, which asks again.
 */

export type AppUses = { uses: AppUse[]; apps: { app: string; tools: string[] }[] };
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

/**
 * A live page as the mate writes it (GET /v1/page-drafts/:id), asked for every 700ms while its card
 * says it's being written. Gone (404) once it's saved, when the card turns into the page anyway.
 */
export function usePageDraft(draftId: string | undefined) {
  const { userId, getToken } = useAuth();
  return useQuery({
    queryKey: ["page-draft", userId, draftId],
    queryFn: async ({ signal }) => read<{ title: string; html: string }>(await apiFetch(() => getToken(), `/v1/page-drafts/${encodeURIComponent(draftId!)}`, { signal }), "The page isn’t there yet."),
    enabled: Boolean(userId && draftId),
    refetchInterval: 700,
    retry: false,
    // Never kept: a draft is only worth seeing while it grows.
    gcTime: 0,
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
    shared: {
      get: async (key: string) => (await read<{ value?: unknown }>(await apiFetch(getToken, `${pagePath(pageId)}/shared?key=${encodeURIComponent(key)}`), "Couldn’t read that.")).value,
      keys: async () => (await read<{ keys: string[] }>(await apiFetch(getToken, `${pagePath(pageId)}/shared`), "Couldn’t read that.")).keys,
      set: async (key: string, value: unknown) => void (await ensureOk(await apiFetch(getToken, `${pagePath(pageId)}/shared`, post(value === undefined ? { key } : { key, value })), "Couldn’t save that.")),
      append: async (key: string, item: unknown) => void (await ensureOk(await apiFetch(getToken, `${pagePath(pageId)}/shared`, post({ key, item })), "Couldn’t add that.")),
    },
    data: async (name: string) => (await read<{ value?: unknown }>(await apiFetch(getToken, `${pagePath(pageId)}/data?name=${encodeURIComponent(name)}`), "Couldn’t read that.")).value,
    callApp: async (app: string, tool: string, args: Record<string, unknown>) =>
      (await read<{ result: unknown }>(await apiFetch(getToken, `${pagePath(pageId)}/apps/call`, post({ app, tool, arguments: args })), `${app} didn’t answer.`)).result,
    ask: async (prompt: string) => (await read<{ text: string }>(await apiFetch(getToken, `${pagePath(pageId)}/ask`, post({ prompt })), "The mate couldn’t answer.")).text,
  };
}

const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export type ShareReply = { status: "shared"; url: string } | { status: "confirm"; message: string };

/** Turns a page's link on; personal details on it come back first to confirm, unless `confirmed`. */
export async function sharePage(getToken: GetToken, pageId: string, confirmed: boolean) {
  return read<ShareReply>(await apiFetch(getToken, `${pagePath(pageId)}/share`, post({ confirmed })), "Couldn’t share the page.");
}

export type SharedPage = { id: string; title: string; format: "doc" | "app"; url: string; sharedAt: string | null; takesQuestions: boolean; sharesData: boolean; visitorAsk: boolean };

/** Every page you've shared by link, for Settings → Shared pages. */
export function useSharedPages() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const key = ["shared-pages", userId];
  const list = useQuery({
    queryKey: key,
    queryFn: async () => (await read<{ pages: SharedPage[] }>(await apiFetch(() => getToken(), "/v1/shared-pages"), "Couldn’t load your shared pages.")).pages,
    enabled: Boolean(userId),
    staleTime: 30_000,
  });
  const change = async (work: Promise<Response>, fallback: string) => {
    await ensureOk(await work, fallback);
    await client.invalidateQueries({ queryKey: key });
  };
  const token = () => getToken();
  return {
    pages: list.data,
    loading: list.isPending,
    error: list.error?.message ?? null,
    unshare: (id: string) => change(apiFetch(token, `${pagePath(id)}/unshare`, post({})), "Couldn’t turn the link off."),
    setVisitorAsk: (id: string, visitorAsk: boolean) => change(apiFetch(token, `${pagePath(id)}/settings`, json({ visitorAsk })), "Couldn’t change that."),
    clearShared: (id: string) => change(apiFetch(token, `${pagePath(id)}/shared`, { method: "DELETE" }), "Couldn’t clear it."),
  };
}
