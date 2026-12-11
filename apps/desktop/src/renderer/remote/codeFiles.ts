import { fileKind, imageType, type ProjectFile } from "@muse-clone/code-core/files";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth/account.ts";
import { apiFetch, ensureOk, read, type GetToken } from "../lib/api.ts";

/**
 * A cloud project's files, as its last run left them (apps/api code-files.ts): the list, one file
 * to show, and downloads. Nothing here starts a computer, except asking for a snapshot a project
 * made before them doesn't have yet.
 */

export type ProjectFiles = { files: ProjectFile[] | null; takenAt: string | null; runId: string | null; hasArchive: boolean };

const filesKey = (userId: string | null | undefined, projectId: string) => ["project-files", userId, projectId] as const;
const base = (projectId: string) => `/v1/code-projects/${encodeURIComponent(projectId)}/files`;

export function useProjectFiles(projectId: string | null, enabled: boolean) {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: filesKey(userId, projectId ?? ""),
    enabled: enabled && Boolean(projectId && userId),
    queryFn: async ({ signal }) => read<ProjectFiles>(await apiFetch(() => getToken(), base(projectId!), { signal }), "Couldn’t load the project’s files."),
  });
  const [refreshing, setRefreshing] = useState(false);
  /** Takes a snapshot now (a few seconds of a computer), then shows it. */
  const refresh = useCallback(async () => {
    if (!projectId) return;
    setRefreshing(true);
    try {
      const fresh = await read<ProjectFiles>(await apiFetch(() => getToken(), `${base(projectId)}/refresh`, { method: "POST" }), "The files couldn’t be read.");
      client.setQueryData(filesKey(userId, projectId), fresh);
    } finally {
      setRefreshing(false);
    }
  }, [client, getToken, projectId, userId]);
  const reload = useCallback(() => client.invalidateQueries({ queryKey: filesKey(userId, projectId ?? "") }), [client, userId, projectId]);
  return { data: query.data ?? null, loading: query.isPending && query.fetchStatus !== "idle", error: query.error?.message ?? null, refresh, refreshing, reload };
}

export type OpenedFile = { kind: "code" | "markdown"; text: string } | { kind: "image"; url: string } | { kind: "other" };

/** One file, ready to show: its text, an image's address, or nothing (it's only for download). */
export function useProjectFile(projectId: string | null, file: ProjectFile | null) {
  const { getToken } = useAuth();
  const [state, setState] = useState<{ path: string; opened: OpenedFile } | { path: string; error: string } | null>(null);
  useEffect(() => {
    setState(null);
    if (!projectId || !file) return;
    const kind = fileKind(file.path, file.size);
    if (kind === "other") return setState({ path: file.path, opened: { kind } });
    const stop = new AbortController();
    let url: string | null = null;
    void (async () => {
      try {
        const response = await ensureOk(await apiFetch(() => getToken(), `${base(projectId)}/raw?path=${encodeURIComponent(file.path)}`, { signal: stop.signal }), "Couldn’t open that file.");
        const bytes = await response.arrayBuffer();
        if (kind === "image") {
          url = URL.createObjectURL(new Blob([bytes], { type: imageType(file.path) }));
          setState({ path: file.path, opened: { kind, url } });
        } else setState({ path: file.path, opened: { kind, text: new TextDecoder().decode(bytes) } });
      } catch (error) {
        if (!stop.signal.aborted) setState({ path: file.path, error: error instanceof Error ? error.message : "Couldn’t open that file." });
      }
    })();
    return () => {
      stop.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [projectId, file, getToken]);
  return state && file && state.path === file.path ? state : null;
}

/** Saves what the API sends as a file, named by its sender or by `name`. */
async function save(getToken: GetToken, path: string, name: string) {
  const response = await ensureOk(await apiFetch(getToken, path), "That download didn’t work. Try again.");
  const named = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? name;
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement("a"), { href: url, download: named });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function useFileDownloads(projectId: string | null) {
  const { getToken } = useAuth();
  return {
    project: () => (projectId ? save(() => getToken(), `${base(projectId)}/archive`, "project.zip") : Promise.resolve()),
    file: (path: string) => (projectId ? save(() => getToken(), `${base(projectId)}/raw?path=${encodeURIComponent(path)}`, path.split("/").pop() || "file") : Promise.resolve()),
  };
}
