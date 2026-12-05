import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";
import { toActivity, type ApiFinding } from "./activity.logic.ts";

/**
 * What mates did (the API's GET /v1/feed), refreshed every 30 seconds while the window is up, since
 * the desktop gets no push. Opening one marks it read (POST /v1/feed/:id/read), as on the phone.
 */

export const activityKey = (userId: string | null | undefined) => ["findings", userId] as const;

export function useActivity(mateOf: (chatId: string | null) => string | null) {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: activityKey(userId),
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => read<{ items: ApiFinding[] }>(await apiFetch(() => getToken(), "/v1/feed", { signal }), "Couldn’t load what your mates did."),
    refetchInterval: 30_000,
  });
  const markRead = useCallback(
    async (id: string) => {
      await read(await apiFetch(() => getToken(), `/v1/feed/${encodeURIComponent(id)}/read`, { method: "POST" }), "Couldn’t mark that as read.");
      await client.invalidateQueries({ queryKey: activityKey(userId) });
    },
    [client, getToken, userId],
  );
  return {
    items: (query.data?.items ?? []).map((finding) => toActivity(finding, mateOf)),
    loading: !query.data && query.isPending,
    error: !query.data && query.error ? query.error.message : null,
    markRead,
  };
}
