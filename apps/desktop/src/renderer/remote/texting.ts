import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";

/**
 * Texting your mates from Messages (the API's texting/): which phones are linked, a code to link
 * another (texted from the phone to the Mates number), and unlinking one. The same routes the
 * phone's Settings uses.
 */

export type TextLink = { handle: string; linkedAt: string; optedOut: boolean };
export type TextCode = { code: string; number: string; smsUrl: string; expiresInSeconds: number };

export function useTexting(watching: boolean) {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const key = ["texting", userId] as const;
  const query = useQuery({
    queryKey: key,
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => read<{ available: boolean; links: TextLink[] }>(await apiFetch(() => getToken(), "/v1/texting", { signal }), "Couldn’t load texting."),
    // While a code is up, look for the new link every few seconds.
    refetchInterval: watching ? 3_000 : false,
  });
  const code = useCallback(async () => read<TextCode>(await apiFetch(() => getToken(), "/v1/texting/code", { method: "POST" }), "Couldn’t get a code. Try again."), [getToken]);
  const unlink = useCallback(async (handle: string) => {
    await read(await apiFetch(() => getToken(), `/v1/texting/links/${encodeURIComponent(handle)}`, { method: "DELETE" }), "Couldn’t unlink. Try again.");
    await client.invalidateQueries({ queryKey: key });
  }, [client, getToken, userId]);
  return { available: query.data?.available ?? false, links: query.data?.links ?? [], loading: query.isPending, error: query.error, code, unlink };
}

/** "+16282822212" as people write it. */
export function prettyNumber(handle: string) {
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(handle);
  return us ? `+1 (${us[1]}) ${us[2]}-${us[3]}` : handle;
}
