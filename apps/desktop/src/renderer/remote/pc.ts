import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/account.ts";
import { useStableCallback } from "../hooks/useStableCallback.ts";
import { apiFetch, read } from "../lib/api.ts";

/**
 * This PC and your other linked computers: the list from the API (GET /v1/pc), and the link itself,
 * which the main process holds (main/pc/DeviceLink.ts) with sign-in tokens handed over from here.
 */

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

/** Changes what a PC lets your mates do, pauses it, or turns its notifications on or off (PATCH /v1/pc/:id); the PC hears at once if it's online. */
export function useUpdatePc() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  return useStableCallback(async (id: string, change: { grants?: PcGrants; paused?: boolean; notify?: boolean }) => {
    await read(await apiFetch(() => getToken(), `/v1/pc/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(change) }), "Couldn’t save that. Try again.");
    await client.invalidateQueries({ queryKey: ["pc-devices", userId] });
  });
}

/** This PC's own link, as the main process sees it: connecting, online or offline, and paused. */
export function usePcLinkStatus(): PcLinkStatus | null {
  const [status, setStatus] = useState<PcLinkStatus | null>(null);
  useEffect(() => {
    void window.mates.pc.status().then(setStatus);
    return window.mates.pc.onStatus(setStatus);
  }, []);
  return status;
}

/**
 * Signing out on this PC: unlink it (the main process forgets its device secret), then revoke the
 * secret with the API (DELETE /v1/pc/:id/secret), while the session can still say who you are.
 * Unlinking goes first, so the API ending the link can't make it ask for a token again. A failure
 * to revoke doesn't stop signing out: the secret is gone from this PC, and the next sign-in here
 * replaces it.
 */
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
