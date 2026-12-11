import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/account.ts";
import { useStableCallback } from "../hooks/useStableCallback.ts";
import { apiFetch, read } from "../lib/api.ts";


import { platform } from "../platform.ts";

export type PcGrants = { screen?: boolean; chrome?: boolean; internet?: boolean };
export type PcDevice = { id: string; name: string | null; platform: string | null; online: boolean; paused: boolean; notify: boolean; grants: PcGrants; lastSeenAt: string | null };

export function usePcDevices(): PcDevice[] | null {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: ["pc-devices", userId],
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => (await read<{ devices: PcDevice[] }>(await apiFetch(() => getToken(), "/v1/pc", { signal }), "Couldn’t load your computers.")).devices,
    refetchInterval: 15_000,
  });
  return query.data ?? null;
}


export function useUpdatePc() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  return useStableCallback(async (id: string, change: { grants?: PcGrants; paused?: boolean; notify?: boolean }) => {
    await read(await apiFetch(() => getToken(), `/v1/pc/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(change) }), "Couldn’t save that. Try again.");
    await client.invalidateQueries({ queryKey: ["pc-devices", userId] });
  });
}

export function usePcLinkStatus(): PcLinkStatus | null {
  const [status, setStatus] = useState<PcLinkStatus | null>(null);
  useEffect(() => {
    void platform.pc.status().then(setStatus);
    return platform.pc.onStatus(setStatus);
  }, []);
  return status;
}

// Unlink locally before revoking: a server-closed socket could otherwise request a fresh token.
export function useSignOutPc() {
  const { getToken } = useAuth();
  return useStableCallback(async () => {
    const pc = window.mates?.pc;
    if (!pc) return;
    const status = await pc.status().catch(() => null);
    pc.disconnect();
    if (!status?.deviceId) return;
    await apiFetch(() => getToken(), `/v1/pc/${encodeURIComponent(status.deviceId)}/secret`, { method: "DELETE" }).catch(() => undefined);
  });
}

export function usePcLink() {
  const { userId, isSignedIn, getToken } = useAuth();
  const token = useStableCallback(() => getToken());
  useEffect(() => {
    const pc = window.mates?.pc;
    const apiUrl = import.meta.env.VITE_API_URL;
    if (!pc || !apiUrl || !userId || !isSignedIn) return;
    let live = true;
    const supply = async () => {
      const fresh = await token().catch(() => null);
      if (live && fresh) pc.connect({ apiUrl, token: fresh });
    };
    void supply();
    const stopAsking = pc.onTokenNeeded(() => void supply());
    const online = () => void supply();
    window.addEventListener("online", online);
    return () => {
      live = false;
      stopAsking();
      window.removeEventListener("online", online);
      pc.disconnect();
    };
  }, [userId, isSignedIn, token]);
}
