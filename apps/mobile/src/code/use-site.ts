import { useAuth } from "@clerk/expo";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { resolveApiUrl } from "../chat/chat-model";

/**
 * A cloud project's published site, as the desktop has it (remote/codeSite.ts): how it is, and
 * publishing it at `<name>.askorin.app`, your own domain, taking it down. Looked at again every few
 * seconds while it builds, and now and then while your domain waits for its DNS.
 */

export type DnsRecord = { type: "A" | "CNAME" | "TXT"; host: string; value: string };
export type Site = {
  name: string;
  url: string;
  status: "publishing" | "live" | "failed" | "unpublished";
  error: string | null;
  publishedAt: string | null;
  behind: boolean;
  domain: { name: string; status: "waiting" | "live"; records: DnsRecord[] } | null;
};
export type SitePublish = { id: string; status: "building" | "live" | "failed"; error: string | null; createdAt: string; readyAt: string | null };
export type SiteState = { site: Site | null; suggestions: string[]; publishable: boolean; publishes: SitePublish[] };
export type NameAnswer = { name: string; available: true } | { available: false; error: string; suggestions: string[] };
export type SiteResult = { site: Site } | { needsName: true; suggestions: string[] } | { error: string; suggestions: string[] };

export const SITES_DOMAIN = "askorin.app";

/** What a site's button says; null when the project can't be published. */
export function siteLabel(state: SiteState | null | undefined): "Publish" | "Publishing…" | "Live" | "Update" | null {
  if (!state?.publishable && !state?.site) return null;
  const site = state.site;
  if (!site || site.status === "unpublished" || (site.status === "failed" && !site.publishedAt)) return "Publish";
  if (site.status === "publishing") return "Publishing…";
  return site.behind ? "Update" : "Live";
}

/** A name as it's typed into the address: lowercase, spaces as dashes, nothing a name can't have. */
export const typedName = (raw: string) => raw.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-{2,}/g, "-").slice(0, 40);
export const addressOf = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

type Body = { site?: Site; needsName?: boolean; suggestions?: string[]; error?: { message?: string } };

export function useSite(projectId: string | null | undefined, enabled = true) {
  const { getToken, userId } = useAuth();
  const client = useQueryClient();
  const key = ["project-site", userId, projectId ?? ""] as const;

  const call = useCallback(
    async (path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}) => {
      const base = resolveApiUrl();
      const token = await getToken();
      if (!base || !token) throw new Error("Sign in and reconnect to continue.");
      return fetch(`${base}/v1/code-projects/${encodeURIComponent(projectId!)}/site${path}`, {
        method: init.method ?? "GET",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: init.signal,
      });
    },
    [getToken, projectId],
  );

  const query = useQuery({
    queryKey: key,
    enabled: enabled && !!projectId && !!userId,
    queryFn: async () => {
      const response = await call("");
      if (!response.ok) throw new Error("Couldn’t load the site.");
      return (await response.json()) as SiteState;
    },
    refetchInterval: (state) => (state.state.data?.site?.status === "publishing" ? 4_000 : state.state.data?.site?.domain?.status === "waiting" ? 30_000 : false),
  });

  const change = useCallback(
    async (path: string, method: string, body?: unknown): Promise<SiteResult> => {
      try {
        const response = await call(path, { method, body });
        const value = (await response.json().catch(() => null)) as Body | null;
        void client.invalidateQueries({ queryKey: key });
        if (response.ok && value?.site) return { site: value.site };
        if (response.ok && value?.needsName) return { needsName: true, suggestions: value.suggestions ?? [] };
        return { error: value?.error?.message ?? "That didn’t work. Try again in a moment.", suggestions: value?.suggestions ?? [] };
      } catch (error) {
        return { error: error instanceof Error ? error.message : "That didn’t work.", suggestions: [] };
      }
    },
    // `key` is made from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [call, client, projectId, userId],
  );

  const checkName = useCallback(
    async (name: string, signal?: AbortSignal): Promise<NameAnswer | null> => {
      const response = await call(`/name?name=${encodeURIComponent(name)}`, { signal });
      return response.ok ? ((await response.json()) as NameAnswer) : null;
    },
    [call],
  );

  return {
    data: query.data ?? null,
    error: query.error,
    refetch: query.refetch,
    publish: (name?: string) => change("/publish", "POST", name ? { name } : {}),
    unpublish: () => change("", "DELETE"),
    setDomain: (domain: string) => change("/domain", "POST", { domain }),
    removeDomain: () => change("/domain", "DELETE"),
    checkName,
  };
}
