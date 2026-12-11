import { platform } from "../platform.ts";
import { useEffect, useState } from "react";
import { toPatches, type DiffSource } from "./diffSource.logic.ts";
import type { Patch } from "./runItems.ts";

export type FolderDiff = { patches: Patch[]; truncated: boolean; base: string | null };

/**
 * A source's changes, read from the Git folder on this computer (main/code/CodeDiff.ts). Null while
 * it loads, and for this run when it hasn't finished or took no checkpoints: the panel then shows
 * what the coder reported. Read again when the source changes, the run finishes, or you come back
 * to the window, since you may have changed the folder meanwhile.
 */
export function useDiffSource({ projectId, runId, source, enabled, runDone }: { projectId: string | null; runId: string; source: DiffSource; enabled: boolean; runDone: boolean }) {
  // Kept with the source it's for, so a switch never shows the last source's files under the new name.
  const [diff, setDiff] = useState<(FolderDiff & { of: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(0);

  useEffect(() => {
    const onFocus = () => setFocused((count) => count + 1);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const shown = source.kind === "commit" ? source.sha : source.kind;
  useEffect(() => {
    setError(null);
    const code = platform.code;
    if (!enabled || !projectId || !code?.diff || (source.kind === "run" && !runDone)) {
      setDiff(null);
      return;
    }
    let live = true;
    const ask = source.kind === "run" ? { kind: "run" as const, runId } : source.kind === "commit" ? { kind: "commit" as const, sha: source.sha } : { kind: source.kind };
    code.diff(projectId, ask).then(
      (result) => {
        if (!live) return;
        if ("error" in result) {
          setDiff(null);
          // This run without checkpoints falls back to what the coder reported, quietly (no words).
          setError(source.kind === "run" ? "" : result.error === "NO_COMMIT" ? "That commit isn’t in this folder anymore." : "These changes couldn’t be read from the folder.");
        } else setDiff({ patches: toPatches(source, result.files), truncated: result.truncated, base: result.base, of: shown });
      },
      () => live && setError(source.kind === "run" ? "" : "These changes couldn’t be read from the folder."),
    );
    return () => {
      live = false;
    };
    // `shown` stands for the source: a new object for the same one doesn't read it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, projectId, runId, shown, runDone, focused]);

  const current = diff?.of === shown ? diff : null;
  const reading = Boolean(platform.code?.diff) && enabled && Boolean(projectId) && !(source.kind === "run" && !runDone);
  return { diff: current, error: error || null, loading: reading && !current && error === null };
}
