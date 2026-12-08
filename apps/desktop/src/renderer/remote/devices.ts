import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { useStableCallback } from "../hooks/useStableCallback.ts";
import { apiFetch, read } from "../lib/api.ts";
import type { DeviceRow, SignedInDevices } from "../settings/devices.logic.ts";

/**
 * Where you're signed in (GET /v1/devices), and taking one off: a phone stops getting your
 * notifications (DELETE /v1/devices/phone/:id), and a computer is unlinked from your mates
 * (DELETE /v1/pc/:id/secret, which revokes its device key and ends its live link).
 */

const key = (userId: string | null | undefined) => ["devices", userId] as const;

export function useSignedInDevices() {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: key(userId),
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => read<SignedInDevices>(await apiFetch(() => getToken(), "/v1/devices", { signal }), "Couldn’t load your devices."),
    refetchInterval: 30_000,
  });
  return {
    devices: query.data ?? null,
    loading: query.isPending && query.fetchStatus !== "idle",
    error: !query.data && query.error ? query.error.message : null,
    retry: () => void query.refetch(),
  };
}

export function useRemoveDevice() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  return useStableCallback(async (device: Pick<DeviceRow, "id" | "kind">) => {
    const path = device.kind === "phone" ? `/v1/devices/phone/${encodeURIComponent(device.id)}` : `/v1/pc/${encodeURIComponent(device.id)}/secret`;
    await read(await apiFetch(() => getToken(), path, { method: "DELETE" }), "Couldn’t do that. Try again.");
    await Promise.all([client.invalidateQueries({ queryKey: key(userId) }), client.invalidateQueries({ queryKey: ["pc-devices", userId] })]);
  });
}
