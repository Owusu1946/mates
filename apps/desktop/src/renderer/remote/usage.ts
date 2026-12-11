import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";
import type { PlanId, UsageWindow } from "../settings/usage.logic.ts";


type Served = { plan: { id: string; label: string }; windows: { kind: "5h" | "week"; usedPct: number; resetsAt: string | null }[] };
export type Usage = { plan: PlanId; label: string; session: UsageWindow; week: UsageWindow };

const LENGTH = { "5h": 5 * 60 * 60_000, week: 7 * 24 * 60 * 60_000 } as const;
const EMPTY: UsageWindow = { usedPercent: 0, startedAt: null, resetsAt: null };

function windowOf(served: Served, kind: "5h" | "week"): UsageWindow {
  const found = served.windows.find((window) => window.kind === kind);
  if (!found) return EMPTY;
  const resetsAt = found.resetsAt ? Date.parse(found.resetsAt) : null;
  return { usedPercent: found.usedPct, startedAt: resetsAt === null ? null : resetsAt - LENGTH[kind], resetsAt };
}

export function usageFrom(served: Served): Usage {
  return { plan: served.plan.id as PlanId, label: served.plan.label, session: windowOf(served, "5h"), week: windowOf(served, "week") };
}

export function useUsage(): Usage | null {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: ["usage", userId],
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => usageFrom(await read<Served>(await apiFetch(() => getToken(), "/v1/usage", { signal }), "Couldn’t load your usage.")),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  return query.data ?? null;
}
