import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";
import { isEnded, toRoutine, toRun, toSpec, type ApiRoutine, type ApiRoutineRun, type Routine } from "./routines.logic.ts";

/**
 * Routines through the same routes the phone uses (apps/mobile/src/routines/model.ts and
 * app/(app)/routine.tsx): the list, a routine's past runs, turning one on or off, saving changes
 * and deleting. Every change carries the version it was made from, so two devices can't overwrite
 * each other; the list loads again afterwards either way.
 */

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
  /** Runs a change, then loads the list and the routine's runs again whether or not it worked. */
  const settle = async <T,>(work: () => Promise<T>) => {
    try {
      return await work();
    } finally {
      await Promise.all([client.invalidateQueries({ queryKey: routinesKey(userId) }), client.invalidateQueries({ queryKey: ["routine-runs", userId] })]);
    }
  };

  return {
    /** On starts a drafted routine or resumes a paused one; off pauses it. */
    setOn: (routine: Routine, on: boolean) =>
      settle(async () => {
        if (on && (routine.drafted || !routine.on)) await control(routine.id, routine.drafted ? "confirm" : "resume", routine.version);
        if (!on && routine.on) await control(routine.id, "pause", routine.version);
      }),
    /**
     * Saves a routine; resolves with its id, or throws why it couldn't. A new one is made and, when
     * on, started, as on the phone. A saved change goes back to draft (the API asks for the change to
     * be confirmed), so a routine that was on is confirmed again straight away.
     */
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
    /** It won't run again; past results stay in the chat. */
    remove: (routine: Routine) => settle(() => control(routine.id, "cancel", routine.version)),
  };
}
