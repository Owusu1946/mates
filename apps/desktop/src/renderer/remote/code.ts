import { mergeCodeItems, readCodeRunUpdates } from "@muse-clone/client-core";
import type { CodeItem } from "@muse-clone/code-core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth/account.ts";
import { DEFAULT_PERMISSION_MODE, type PermissionMode } from "../code/contextStrip.logic.ts";
import { isActive } from "@muse-clone/code-core/timeline";
import { apiFetch, read } from "../lib/api.ts";
import { codeKey, codePlaces, type ApiProject, type ApiRun } from "./code.logic.ts";

/**
 * Your coding projects and runs, live from the API (docs/desktop/coding.md, PR 5a): the sidebar's
 * list, and one run's items as they happen, from its stream.
 */

export function useCodeList(enabled: boolean) {
  const { userId, getToken } = useAuth();
  const query = useQuery({
    queryKey: codeKey(userId),
    enabled: enabled && Boolean(userId),
    queryFn: async ({ signal }) => {
      const [projects, runs] = await Promise.all([
        read<{ projects: ApiProject[] }>(await apiFetch(() => getToken(), "/v1/code-projects", { signal }), "Couldn’t load your projects."),
        read<{ runs: ApiRun[] }>(await apiFetch(() => getToken(), "/v1/code-runs", { signal }), "Couldn’t load your runs."),
      ]);
      return codePlaces(projects.projects, runs.runs);
    },
    // Quicker while something runs, so its dot keeps up.
    refetchInterval: (state) => (state.state.data?.runs.some((run) => run.status === "working") ? 10_000 : 60_000),
  });
  return { places: query.data?.places ?? [], runs: query.data?.runs ?? [], loading: query.isPending && query.fetchStatus !== "idle", error: !query.data && query.error ? query.error.message : null };
}

/** Starts work in a project; resolves with the run's id. */
export function useStartRun() {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  return useCallback(
    async (projectId: string, task: string, permissionMode: PermissionMode = DEFAULT_PERMISSION_MODE) => {
      const body = await read<{ runId: string }>(await apiFetch(() => getToken(), `/v1/code-projects/${encodeURIComponent(projectId)}/runs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task, permissionMode }) }), "Couldn’t start that.");
      void client.invalidateQueries({ queryKey: codeKey(userId) });
      return body.runId;
    },
    [client, getToken, userId],
  );
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
});

/** One run's items, kept live from its stream until it ends; reconnects if the stream drops. */
export function useCodeRun(runId: string) {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const [state, setState] = useState<{ items: CodeItem[]; status: string; loaded: boolean; error: string | null }>({ items: [], status: "queued", loaded: false, error: null });

  useEffect(() => {
    const stop = new AbortController();
    const signal = stop.signal;
    setState({ items: [], status: "queued", loaded: false, error: null });
    void (async () => {
      let status = "queued";
      let failures = 0;
      while (!signal.aborted) {
        try {
          // Each connection starts from the whole list, then follows the stream.
          const saved = await read<{ items: CodeItem[]; status: string }>(await apiFetch(() => getToken(), `/v1/code-runs/${encodeURIComponent(runId)}/items`, { signal }), "Couldn’t load this run.");
          status = saved.status;
          setState({ items: saved.items, status, loaded: true, error: null });
          if (!isActive(status)) break;
          const response = await apiFetch(() => getToken(), `/v1/code-runs/${encodeURIComponent(runId)}/stream`, { headers: { accept: "text/event-stream" }, signal });
          if (!response.ok || !response.body) throw new Error("The run’s live view couldn’t be reached.");
          failures = 0;
          for await (const update of readCodeRunUpdates<CodeItem>(response.body, signal)) {
            status = update.status;
            setState((current) => ({ ...current, items: mergeCodeItems(current.items, update.items), status }));
            if (!isActive(status)) break;
          }
          if (!isActive(status)) break;
        } catch (error) {
          if (signal.aborted) return;
          failures++;
          setState((current) => ({ ...current, loaded: true, error: failures >= 3 ? (error instanceof Error ? error.message : "Couldn’t load this run.") : current.error }));
        }
        await sleep(Math.min(10_000, 1_000 * 2 ** failures), signal);
      }
      // It ended: the list's dot catches up now.
      if (!signal.aborted) void client.invalidateQueries({ queryKey: codeKey(userId) });
    })();
    return () => stop.abort();
  }, [client, getToken, runId, userId]);

  const post = useCallback(
    async (path: string, body: unknown, failure: string) => read<unknown>(await apiFetch(() => getToken(), `/v1/code-runs/${encodeURIComponent(runId)}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), failure),
    [getToken, runId],
  );
  return {
    ...state,
    /** A message while it works: the coder takes it at its next safe point. */
    steer: (text: string) => post("/messages", { text }, "Your message didn’t reach the coder."),
    stop: () => post("/cancel", {}, "Couldn’t stop the run."),
    answer: (requestId: string, allow: boolean) => post(`/approvals/${encodeURIComponent(requestId)}`, { decision: allow ? "accept" : "decline" }, "Your answer didn’t reach the coder."),
    /** Puts back the run's changes; answers with the files restored and the ones kept because they changed since. */
    undo: async () => {
      const result = (await post("/undo", {}, "The changes couldn’t be undone.")) as { restored: string[]; kept: string[] };
      void client.invalidateQueries({ queryKey: codeKey(userId) });
      return result;
    },
  };
}

type ApiPreview = { status: string; link: string | null; place?: "cloud" | "device"; error: string | null };

/** How long a cloud app may take to start before we stop waiting for it here. */
const APP_START_MS = 4 * 60_000;

/**
 * Runs a project's app and shows it. A folder on this computer opens its own panel there
 * (main/code/AppPreview.ts); a cloud app comes up in its sandbox, then `show` gets its private link.
 */
export function useOpenApp(show: (link: string) => void) {
  const { getToken } = useAuth();
  return useCallback(
    async (projectId: string, options: { restart?: boolean } = {}) => {
      const path = `/v1/code-projects/${encodeURIComponent(projectId)}/preview`;
      const started = await read<{ preview: ApiPreview }>(await apiFetch(() => getToken(), path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ restart: options.restart === true }) }), "The app couldn’t start.");
      if (started.preview.place === "device") return;
      let preview = started.preview;
      const deadline = Date.now() + APP_START_MS;
      while (preview.status === "starting" && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        preview = (await read<{ preview: ApiPreview | null }>(await apiFetch(() => getToken(), path), "The app couldn’t start.")).preview ?? preview;
      }
      if (preview.status === "live" && preview.link) return show(preview.link);
      throw new Error(preview.error ?? "The app is taking a while to start. Try again in a minute.");
    },
    [getToken, show],
  );
}
