import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { useStableCallback } from "../hooks/useStableCallback.ts";
import { apiFetch, read } from "../lib/api.ts";

/**
 * "About you": what you told your lead mate about yourself (GET/PUT /v1/about, apps/api/src/about.ts),
 * as on the phone's Memory screen. Your mates turn it into memories a few seconds after a save.
 */

export type About = { bio: string; updatedAt: string | null };

/** The API's limit (MAX_BIO_CHARS in about.ts). */
export const MAX_BIO_CHARS = 4_000;

const key = (userId: string | null | undefined) => ["about", userId] as const;

export function useAbout() {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: key(userId),
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => read<About>(await apiFetch(() => getToken(), "/v1/about", { signal }), "Couldn’t load what you shared."),
  });
  return {
    about: query.data ?? null,
    loading: query.isPending && query.fetchStatus !== "idle",
    error: !query.data && query.error ? query.error.message : null,
    retry: () => void query.refetch(),
  };
}

/** Saves it; `forgetLearned` (when clearing it) also removes the memories that came from it. */
export function useSaveAbout() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  return useStableCallback(async (input: { bio: string; forgetLearned?: boolean }) => {
    const about = await read<About>(
      await apiFetch(() => getToken(), "/v1/about", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }),
      "Couldn’t save that. Check your connection and try again.",
    );
    client.setQueryData(key(userId), about);
    // Its memories arrive a few seconds later; the list refreshes now and on its own timer.
    void client.invalidateQueries({ queryKey: ["memories", userId] });
    return about;
  });
}
