import { useAuth } from "../auth/account.ts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { apiFetch, type GetToken } from "../lib/api.ts";
import { followRun, isFollowing } from "./liveRuns.ts";
import { threadKey } from "./thread.ts";

const ACTIVE_MS = 2_000;
const IDLE_MS = 20_000;

type RunRow = { id: string; status: string };
type RunDetail = { id: string; status: string; assistantMessageId: string; parentId: string | null };

const isActive = (run: RunRow) => run.status === "queued" || run.status === "running";

export function useRunWatch(chatId: string) {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();

  useEffect(() => {
    if (!userId) return;
    const token: GetToken = () => getToken();
    const key = threadKey(userId, chatId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let checking = false;

    const check = async () => {
      checking = true;
      let active = false;
      if (document.visibilityState === "visible") {
        try {
          const response = await apiFetch(token, `/v1/runs?chatId=${encodeURIComponent(chatId)}`);
          const runs = response.ok ? (((await response.json()) as { runs?: RunRow[] }).runs ?? []) : [];
          for (const run of runs.filter(isActive)) {
            active = true;
            if (isFollowing(run.id)) continue;
            const detail = await apiFetch(token, `/v1/runs/${encodeURIComponent(run.id)}?after=0`);
            const body = detail.ok ? ((await detail.json()) as { run?: RunDetail }) : null;
            if (stopped || !body?.run?.parentId) continue;
            void client.invalidateQueries({ queryKey: key });
            followRun(client, token, { runId: run.id, chatKey: key, replyId: body.run.assistantMessageId, parentId: body.run.parentId });
          }
        } catch {
        }
      }
      checking = false;
      if (!stopped) timer = setTimeout(() => void check(), active ? ACTIVE_MS : IDLE_MS);
    };

    void check();
    const now = () => {
      if (checking) return;
      clearTimeout(timer);
      void check();
    };
    document.addEventListener("visibilitychange", now);
    window.addEventListener("focus", now);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("focus", now);
    };
  }, [chatId, client, getToken, userId]);
}

const WATCHING_MS = 15_000;

export function useWatching(chatId: string) {
  const { userId, getToken } = useAuth();

  useEffect(() => {
    if (!userId) return;
    const token: GetToken = () => getToken();
    const beat = () => {
      if (document.hasFocus()) void apiFetch(token, `/v1/chats/${encodeURIComponent(chatId)}/watching`, { method: "POST" }).catch(() => undefined);
    };
    beat();
    const timer = setInterval(beat, WATCHING_MS);
    window.addEventListener("focus", beat);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", beat);
    };
  }, [chatId, getToken, userId]);
}
