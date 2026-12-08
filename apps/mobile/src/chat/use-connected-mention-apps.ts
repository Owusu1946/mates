import { useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@clerk/expo";
import { createApiClient } from "../data/api";
import type { AppConnection } from "@expojet/api-contract";

export function useConnectedMentionApps() {
  const { getToken, userId } = useAuth();
  const tokenRef = useRef(getToken);
  tokenRef.current = getToken;
  const api = useMemo(() => createApiClient(() => tokenRef.current()), []);
  return useQuery({
    queryKey: ["connected-apps", userId, "mentions"],
    enabled: !!userId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const apps: AppConnection[] = [];
      let cursor: string | undefined;
      do {
        const response = await api.v1.apps.$get({
          query: { connected: "true", ...(cursor ? { cursor } : {}) },
        });
        if (!response.ok) throw new Error("Couldn’t load connected apps.");
        const page = (await response.json()) as {
          apps: AppConnection[];
          nextCursor: string | null;
        };
        apps.push(...page.apps.filter((app) => app.connected || app.noAuth));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return apps;
    },
  });
}
