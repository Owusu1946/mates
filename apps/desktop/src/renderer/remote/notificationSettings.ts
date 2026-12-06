import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { useStableCallback } from "../hooks/useStableCallback.ts";
import { apiFetch, read } from "../lib/api.ts";
import type { MateNotificationSettings, NotificationSettingsInput } from "../settings/notifications.logic.ts";

/**
 * Your mates' notification settings (GET/PUT /v1/mates/:id/notification-settings): a mode and quiet
 * hours each, which your phone and this computer both follow. One request per mate; a crew is a
 * handful of mates, so they go together.
 */

const key = (userId: string | null | undefined) => ["notification-settings", userId] as const;
const path = (mateId: string) => `/v1/mates/${encodeURIComponent(mateId)}/notification-settings`;

/** Each mate's settings, in the order of `mateIds`. */
export function useNotificationSettings(mateIds: string[]) {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: [...key(userId), mateIds.join(",")],
    enabled: Boolean(userId) && mateIds.length > 0,
    queryFn: ({ signal }) =>
      Promise.all(mateIds.map(async (mateId) => (await read<{ settings: MateNotificationSettings }>(await apiFetch(() => getToken(), path(mateId), { signal }), "Couldn’t load your notification settings.")).settings)),
  });
  return { settings: query.data ?? null, loading: query.isPending && query.fetchStatus !== "idle", error: query.error ? query.error.message : null };
}

/** Saves the same settings for each of these mates, then loads them again (whatever saved, even when one failed). */
export function useSaveNotificationSettings() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  return useStableCallback(async (mateIds: string[], input: NotificationSettingsInput) => {
    try {
      await Promise.all(mateIds.map(async (mateId) =>
        read(await apiFetch(() => getToken(), path(mateId), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }), "Couldn’t save that. Try again.")));
    } finally {
      await client.invalidateQueries({ queryKey: key(userId) });
    }
  });
}
