import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";
import { isEnded, toRoutine, toRun, toSpec, type ApiRoutine, type ApiRoutineRun, type Routine } from "./routines.logic.ts";


export const routinesKey = (userId: string | null | undefined) => ["routines", userId] as const;

export function useRoutines(mateOf: (chatId: string | null) => string | null) {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: routinesKey(userId),
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => read<{ routines: ApiRoutine[] }>(await apiFetch(() => getToken(), "/v1/schedules", { signal }), "Couldn’t load your routines."),
    refetchInterval: 30_000,
  });
  return {
    routines: (query.data?.routines ?? []).filter((routine) => !isEnded(routine)).map((routine) => toRoutine(routine, mateOf)),
    loading: !query.data && query.isPending,
    error: !query.data && query.error ? query.error.message : null,
  };
}

export function useRoutineRuns(id: string | null) {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: ["routine-runs", userId, id],
    enabled: Boolean(userId && id),
    queryFn: async ({ signal }) => read<{ runs: ApiRoutineRun[] }>(await apiFetch(() => getToken(), `/v1/schedules/${id}/runs`, { signal }), "Couldn’t load past runs."),
  });
  return { runs: (query.data?.runs ?? []).map(toRun), loading: !query.data && query.isPending };
}

export function useRoutineActions() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const post = async <T,>(path: string, method: string, body: unknown) =>
    read<T>(await apiFetch(() => getToken(), path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), "Couldn’t update this routine. Try again.");
  const control = (id: string, action: "confirm" | "pause" | "resume" | "cancel", version: number) => post<{ routine: ApiRoutine }>(`/v1/schedules/${id}/control`, "POST", { action, version });
  const settle = async <T,>(work: () => Promise<T>) => {
    try {
      return await work();
    } finally {
      await Promise.all([client.invalidateQueries({ queryKey: routinesKey(userId) }), client.invalidateQueries({ queryKey: ["routine-runs", userId] })]);
    }
  };

  return {
    setOn: (routine: Routine, on: boolean) =>
      settle(async () => {
        if (on && (routine.drafted || !routine.on)) await control(routine.id, routine.drafted ? "confirm" : "resume", routine.version);
        if (!on && routine.on) await control(routine.id, "pause", routine.version);
      }),
    save: (routine: Routine, isNew: boolean) =>
      settle(async () => {
        const result = toSpec(routine);
        if ("error" in result) throw new Error(result.error);
        const { routine: saved } = isNew
          ? await post<{ routine: ApiRoutine }>("/v1/schedules/draft", "POST", result.spec)
          : await post<{ routine: ApiRoutine }>(`/v1/schedules/${routine.id}`, "PATCH", { spec: result.spec, version: routine.version });
        if (routine.on) await control(saved.id, "confirm", saved.version);
        return saved.id;
      }),
    remove: (routine: Routine) => settle(() => control(routine.id, "cancel", routine.version)),
  };
}
