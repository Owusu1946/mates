import { useAuth } from "@clerk/expo";
import { isActive, type CodeItem } from "@muse-clone/code-core/timeline";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { runRequest } from "../chat/background-chat";

type RunState = { items: CodeItem[]; status: string };

export const codeRunKey = (userId: string | null | undefined, runId: string) => ["code-run-items", userId, runId] as const;

/**
 * A coding run as the phone follows it: its items and status, read again every moment while it
 * works and left alone once it's done. The desktop streams the same items; a phone in someone's
 * pocket polls only while it's open, which is cheaper than holding a stream.
 */
export function useCodeRun(runId: string | null) {
  const { getToken, userId } = useAuth();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: codeRunKey(userId, runId ?? ""),
    enabled: !!runId,
    queryFn: () => runRequest<RunState>(getToken, `code-runs/${runId}/items`),
    refetchInterval: (state) => (isActive(state.state.data?.status ?? "queued") ? 1_500 : false),
    staleTime: (state) => (isActive(state.state.data?.status ?? "queued") ? 0 : 60_000),
  });
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: codeRunKey(userId, runId ?? "") }), [client, userId, runId]);

  const answer = useCallback(
    async (requestId: string, allow: boolean) => {
      await runRequest(getToken, `code-runs/${runId}/approvals/${encodeURIComponent(requestId)}`, { decision: allow ? "accept" : "decline" });
      await refresh();
    },
    [getToken, runId, refresh],
  );
  const stop = useCallback(async () => {
    await runRequest(getToken, `code-runs/${runId}/cancel`, {});
    await refresh();
  }, [getToken, runId, refresh]);

  return { items: query.data?.items ?? [], status: query.data?.status ?? "queued", loaded: query.data !== undefined, error: query.error, answer, stop };
}
