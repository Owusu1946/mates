import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";

/**
 * A cloud project's published site (apps/api code-sites.ts): how it is, publishing it at
 * `<name>.askorin.app`, your own domain, renaming and taking it down. It's looked at again every
 * few seconds while it's building, and now and then while your domain waits for its DNS.
 */

import type { Site, SiteState, NameAnswer, SiteResult } from "../code/site.logic.ts";
export type { DnsRecord, SiteDomain, Site, SitePublish, SiteState, NameAnswer, SiteResult } from "../code/site.logic.ts";

const siteKey = (userId: string | null | undefined, projectId: string) => ["project-site", userId, projectId] as const;
const base = (projectId: string) => `/v1/code-projects/${encodeURIComponent(projectId)}/site`;

type Body = { site?: Site; needsName?: boolean; suggestions?: string[]; error?: { message?: string } };

async function answer(response: Response): Promise<SiteResult> {
  const body = (await response.json().catch(() => null)) as Body | null;
  if (response.ok && body?.site) return { site: body.site };
  if (response.ok && body?.needsName) return { needsName: true, suggestions: body.suggestions ?? [] };
  return { error: body?.error?.message ?? "That didn’t work. Try again in a moment.", suggestions: body?.suggestions ?? [] };
}

export function useSite(projectId: string | null, enabled = true) {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const key = siteKey(userId, projectId ?? "");
  const query = useQuery({
    queryKey: key,
    enabled: enabled && Boolean(projectId && userId),
    queryFn: async ({ signal }) => read<SiteState>(await apiFetch(() => getToken(), base(projectId!), { signal }), "Couldn’t load the site."),
    refetchInterval: (current) => {
      const site = current.state.data?.site;
      if (site?.status === "publishing") return 4_000;
      if (site?.domain?.status === "waiting") return 30_000;
      return false;
    },
  });

  /** Runs a change, then shows the site as it now is (and its history, from a fresh look). */
  const change = useCallback(
    async (path: string, init: RequestInit) => {
      if (!projectId) return { error: "No project.", suggestions: [] } satisfies SiteResult;
      const result = await answer(await apiFetch(() => getToken(), `${base(projectId)}${path}`, { ...init, headers: { "content-type": "application/json" } })).catch(
        (error: unknown): SiteResult => ({ error: error instanceof Error ? error.message : "That didn’t work.", suggestions: [] }),
      );
      if ("site" in result) client.setQueryData<SiteState>(key, (old) => (old ? { ...old, site: result.site } : old));
      void client.invalidateQueries({ queryKey: key });
      return result;
    },
    // `key` is made from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, getToken, projectId, userId],
  );

  const publish = useCallback((name?: string) => change("/publish", { method: "POST", body: JSON.stringify(name ? { name } : {}) }), [change]);
  const rename = useCallback((name: string) => change("", { method: "PATCH", body: JSON.stringify({ name }) }), [change]);
  const unpublish = useCallback(() => change("", { method: "DELETE" }), [change]);
  const setDomain = useCallback((domain: string) => change("/domain", { method: "POST", body: JSON.stringify({ domain }) }), [change]);
  const removeDomain = useCallback(() => change("/domain", { method: "DELETE" }), [change]);

  /** Whether a name is free for this project's address. */
  const checkName = useCallback(
    async (name: string, signal?: AbortSignal) => read<NameAnswer>(await apiFetch(() => getToken(), `${base(projectId!)}/name?name=${encodeURIComponent(name)}`, { signal }), "Couldn’t check that name."),
    [getToken, projectId],
  );

  return { data: query.data ?? null, loading: query.isPending && query.fetchStatus !== "idle", error: query.error?.message ?? null, retry: () => void query.refetch(), publish, rename, unpublish, setDomain, removeDomain, checkName };
}
