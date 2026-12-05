import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useAuth } from "../auth/account.ts";
import { useStableCallback } from "../hooks/useStableCallback.ts";
import { apiFetch, read } from "../lib/api.ts";

/**
 * This PC and your other linked computers: the list from the API (GET /v1/pc), and the link itself,
 * which the main process holds (main/pc/DeviceLink.ts) with sign-in tokens handed over from here.
 */

export type PcGrants = { screen?: boolean; chrome?: boolean; internet?: boolean };
export type PcDevice = { id: string; name: string | null; platform: string | null; online: boolean; paused: boolean; grants: PcGrants; lastSeenAt: string | null };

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

/**
 * Keeps this PC linked while you're signed in. Mounted once, in the signed-in layout: it hands the
 * main process a fresh token now, again whenever the main process asks (each reconnect) and when the
 * network comes back, and unlinks on signing out (the layout unmounting, or Clerk signing out).
 */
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
