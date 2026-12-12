import { useAuth } from "./account.ts";
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { read, useApi } from "../lib/api.ts";
import type { ApiMatesBody } from "../data/toDesktop.logic.ts";
import { matesKey } from "../remote/crew.ts";

export type LeaderSetup = { status: "loading" | "needed" | "done" };
const readyKey = (userId: string) => `mates.leader-ready.${userId}`;
function remembered(userId: string | null | undefined) {
  try {
    return !!userId && localStorage.getItem(readyKey(userId)) === "1";
  } catch {
    return false;
  }
}
export function rememberLeaderSetup(userId: string) {
  try {
    localStorage.setItem(readyKey(userId), "1");
  } catch {}
}
export function useLeaderSetup(): LeaderSetup {
  const { userId } = useAuth();
  const api = useApi();
  const known = remembered(userId);
  const query = useQuery({
    queryKey: matesKey(userId),
    queryFn: async () => read<ApiMatesBody>(await api.v1.mates.$get(), "Couldn’t load your mates."),
    enabled: Boolean(userId),
    staleTime: 60_000,
  });
  const startedFor = useRef<string | null>(null);
  const leader = query.data?.mates.find((mate) => mate.isDefault);
  const completed = known || Boolean(query.data && (!leader || leader.setupAt));
  if (userId && !query.isPending && !query.isError && !completed) startedFor.current = userId;
  const inProgress = Boolean(userId && startedFor.current === userId);
  const done = !inProgress && completed;
  useEffect(() => {
    if (done && userId) rememberLeaderSetup(userId);
  }, [done, userId]);
  return { status: done || (!inProgress && query.isError) ? "done" : query.isPending ? "loading" : "needed" };
}
