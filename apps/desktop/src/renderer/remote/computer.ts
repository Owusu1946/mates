import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth/account.ts";
import { pollEvery, type ComputerStatus, type ComputerView } from "../computer/computer.logic.ts";
import { apiFetch, read } from "../lib/api.ts";


let watchers = 0;
const listeners = new Set<() => void>();

export function useWatchingComputer(on: boolean) {
  useEffect(() => {
    if (!on) return;
    watchers++;
    for (const listener of listeners) listener();
    return () => {
      watchers--;
      for (const listener of listeners) listener();
    };
  }, [on]);
}

export type GoalReply = { choice: "approve" | "decline" | "continue" } | { text: string };

export function useComputer() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const key = ["computer", userId] as const;
  const [, setWatching] = useState(watchers);
  useEffect(() => {
    const listener = () => setWatching(watchers);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);

  const query = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => read<ComputerStatus>(await apiFetch(() => getToken(), watchers > 0 ? "/v1/computer?watching=1" : "/v1/computer", { signal }), "Couldn’t reach your computer."),
    refetchInterval: (q) => pollEvery(q.state.data, watchers > 0),
    staleTime: 1_000,
    enabled: Boolean(userId),
  });

  const post = useCallback(
    async <T,>(path: string, body?: unknown) =>
      read<T>(await apiFetch(() => getToken(), path, { method: "POST", ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) }), "Your computer couldn’t do that. Try again."),
    [getToken],
  );
  const act = useCallback(
    async (action: "start" | "stop" | "takeover" | "handback") => {
      const next = await post<ComputerView>(`/v1/computer/${action}`);
      client.setQueryData(key, { available: true, ...next } satisfies ComputerStatus);
      return next;
    },
    [client, post, userId],
  );
  const cancel = useCallback(async (goalId: string) => {
    await post(`/v1/computer/goals/${encodeURIComponent(goalId)}/cancel`);
    await client.invalidateQueries({ queryKey: key });
  }, [client, post, userId]);
  const reply = useCallback(async (goalId: string, answer: GoalReply) => {
    await post(`/v1/computer/goals/${encodeURIComponent(goalId)}/reply`, answer);
    await client.invalidateQueries({ queryKey: key });
  }, [client, post, userId]);

  const data = query.data;
  return { available: data?.available === true, view: data?.available ? data : null, loading: query.isPending, error: query.error, act, cancel, reply };
}
