import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { useStableCallback } from "../hooks/useStableCallback.ts";
import { apiFetch, read } from "../lib/api.ts";
import type { Grant } from "../settings/permissions.logic.ts";

/**
 * What your mates may do without asking, the phone's way (GET /v1/permissions), and removing one
 * (DELETE /v1/permissions/:id): after that, mates ask again next time.
 */

const key = (userId: string | null | undefined) => ["permissions", userId] as const;

export function usePermissions() {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: key(userId),
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => (await read<{ grants: Grant[] }>(await apiFetch(() => getToken(), "/v1/permissions", { signal }), "Couldn’t load permissions.")).grants,
  });
  return {
    grants: query.data ?? null,
    loading: query.isPending && query.fetchStatus !== "idle",
    error: !query.data && query.error ? query.error.message : null,
    retry: () => void query.refetch(),
  };
}

export function useRemovePermission() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  return useStableCallback(async (id: string) => {
    await read(await apiFetch(() => getToken(), `/v1/permissions/${encodeURIComponent(id)}`, { method: "DELETE" }), "Couldn’t remove that. Try again.");
    await client.invalidateQueries({ queryKey: key(userId) });
  });
}
