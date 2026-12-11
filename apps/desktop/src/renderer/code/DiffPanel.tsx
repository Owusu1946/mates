import { PatchDiff } from "@pierre/diffs/react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Button } from "../components/ui/Button.tsx";
import { useAppearance } from "../theme/appearance.ts";
import { DiffStat } from "./DiffStat.tsx";
import type { Patch } from "./runItems.ts";
import { PanelBoundary } from "../components/PanelBoundary.tsx";
import { displayPatch, patchFileStat, totalStat, type FileStat } from "./diffStat.logic.ts";
import { DiffWorkerPool } from "./DiffWorkerPool.tsx";

export type DiffStyle = "split" | "unified";

export const SURFACE_CSS = `
[data-diffs-header], [data-diff], [data-file] {
  --diffs-header-font-family: var(--font-sans) !important;
  --diffs-font-family: var(--font-mono) !important;
  --diffs-bg: var(--canvas) !important;
  --diffs-light-bg: var(--canvas) !important;
  --diffs-dark-bg: var(--canvas) !important;
}
[data-diffs-header] {
  position: sticky !important;
  top: 0;
  z-index: 4;
  height: 32px !important;
  min-height: 32px !important;
  padding-block: 0 !important;
  padding-inline: 12px !important;
  font-size: 12px !important;
  background-color: var(--canvas) !important;
  border-bottom: 1px solid var(--line) !important;
}
`;

type DiffPanelProps = {
  patches: Patch[];
  focusPath: string | null;
  diffStyle: DiffStyle;
  wrap: boolean;
  onDiffStyle: (style: DiffStyle) => void;
  onWrap: (wrap: boolean) => void;
  /** Where the changes come from, for a Git folder on this computer (DiffSourcePicker). */
  source?: ReactNode;
  /** Read from git rather than reported by the coder: a file without a diff is one git can't show. */
  fromGit?: boolean;
  loading?: boolean;
  empty?: string;
  /** Said above the files: the diff was cut, or couldn't be read. */
  notice?: string | null;
};

export function DiffPanel({ patches, focusPath, diffStyle, wrap, onDiffStyle, onWrap, source, fromGit = false, loading = false, empty, notice }: DiffPanelProps) {
  const { dark } = useAppearance();
  const scroller = useRef<HTMLDivElement>(null);
  // Only whole diffs are drawn; the rest show their counts (a folder without Git, or a diff cut short).
  const files = patches.map((patch) => ({ ...patch, stat: patchFileStat(patch), drawable: displayPatch(patch.path, patch.patch) }));
  const total = totalStat(files.map((file) => file.stat));

  useLayoutEffect(() => {
    if (!focusPath) return;
    scroller.current?.querySelector(`[data-path="${CSS.escape(focusPath)}"]`)?.scrollIntoView({ block: "start" });
  }, [focusPath]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3">
        {source}
        <span className="shrink-0 text-xs font-medium">{files.length === 1 ? "1 file" : `${files.length} files`}</span>
        <DiffStat additions={total.additions} deletions={total.deletions} />
        <div className="flex-1" />
        <Button
          variant="ghost-muted"
          size="icon-xs"
          icon={diffStyle === "split" ? "rows" : "columns"}
          aria-label={diffStyle === "split" ? "Show in one column" : "Show side by side"}
          onClick={() => onDiffStyle(diffStyle === "split" ? "unified" : "split")}
        />
        <Button variant={wrap ? "secondary" : "ghost-muted"} size="icon-xs" icon="wrap" aria-label="Wrap long lines" aria-pressed={wrap} onClick={() => onWrap(!wrap)} />
      </div>
      {notice && <p className="shrink-0 border-b border-line px-3 py-2 text-2xs text-ink-soft">{notice}</p>}
      {loading ? (
        <p className="m-auto text-center text-ink-soft">Reading the changes…</p>
      ) : files.length === 0 ? (
        <p className="m-auto max-w-56 text-center text-ink-soft">{empty ?? "No changes yet. They show here as the mate makes them."}</p>
      ) : (
        <div ref={scroller} className="min-h-0 flex-1 overflow-auto select-text">
          <DiffWorkerPool>
            {files.map((file) => (
              <section key={file.id} data-path={file.path} className="border-b border-line">
                {file.drawable ? (
                  <PanelBoundary fallback={<NoDiff stat={file.stat} reason="This diff couldn’t be shown." />}>
                    <PatchDiff patch={file.drawable} options={{ diffStyle, overflow: wrap ? "wrap" : "scroll", themeType: dark ? "dark" : "light", unsafeCSS: SURFACE_CSS }} />
                  </PanelBoundary>
                ) : (
                  <NoDiff stat={file.stat} reason={file.patch.startsWith("…") ? "This diff is too long to show here." : fromGit ? "Git can’t show this file’s changes, as with images and other binary files." : "The coder didn’t give a diff for this file."} />
                )}
              </section>
            ))}
          </DiffWorkerPool>
        </div>
      )}
    </div>
  );
}

/** A changed file the diff view can't draw: its name, its counts, and why. */
function NoDiff({ stat, reason }: { stat: FileStat; reason: string }) {
  return (
    <div className="flex flex-col gap-1 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{stat.path}</span>
        <DiffStat additions={stat.additions} deletions={stat.deletions} />
      </div>
      <p className="text-2xs text-ink-soft">{reason}</p>
    </div>
  );
}

