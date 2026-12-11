import type { ComposerEditorHandle } from "../chat/ComposerEditor.tsx";
import { useEffect, useMemo, useState, type Ref } from "react";
import { ChatComposer } from "../chat/ChatComposer.tsx";
import { PanelBoundary } from "../components/PanelBoundary.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Dialog } from "../components/ui/Dialog.tsx";
import type { Mate } from "../data/sampleCrew.ts";
import { useCodeRun } from "../remote/code.ts";
import { useSite } from "../remote/codeSite.ts";
import { ContextTray, PermissionControl } from "./ContextStrip.tsx";
import { shouldShowContextStrip, type PermissionMode } from "./contextStrip.logic.ts";
import { DiffPanel, type DiffStyle } from "./DiffPanel.tsx";
import { DiffSourcePicker } from "./DiffSourcePicker.tsx";
import { FilesPanel } from "./FilesPanel.tsx";
import { emptyText, THIS_RUN, type DiffSource } from "./diffSource.logic.ts";
import { isActive, liveRun, runStatusOf } from "@muse-clone/code-core/timeline";
import { RightPanel } from "./RightPanel.tsx";
import { RunHeader } from "./RunHeader.tsx";
import type { RunRow } from "./runItems.ts";
import { RunTimeline } from "./RunTimeline.tsx";
import { siteButton } from "./site.logic.ts";
import { SiteDialog } from "./SiteDialog.tsx";
import { commandText } from "./terminalFeed.logic.ts";
import { TerminalDrawer } from "./TerminalDrawer.tsx";
import { useDiffSource } from "./useDiffSource.ts";
import { useFolderInfo } from "./useFolderInfo.ts";

/** `diff` is whether the side panel is open; `tab` is what it shows: the diff, or a cloud project's files. */
export type CodePanels = { diff: boolean; tab: "diff" | "files"; terminal: boolean; diffStyle: DiffStyle; wrap: boolean; focusPath: string | null };

type RunViewProps = {
  runId: string;
  /** The run as the list has it: title, branch, where, pull request. */
  row: RunRow | undefined;
  placeName: string;
  mate: Mate;
  panels: CodePanels;
  onPanels: (change: Partial<CodePanels>) => void;
  draft: string;
  onDraft: (text: string) => void;
  /** After a run in a project ends, a message starts the next one there (T3 Code's follow-up turn). */
  onFollowUp: ((text: string, mode: PermissionMode) => Promise<void>) | null;
  composerRef: Ref<ComposerEditorHandle>;
  workbench: boolean;
};


export function RunView({ runId, row, placeName, mate, panels, onPanels, draft, onDraft, onFollowUp, composerRef, workbench }: RunViewProps) {
  const run = useCodeRun(runId);
  const view = useMemo(() => liveRun(run.items, run.status), [run.items, run.status]);
  const [problem, setProblem] = useState<string | null>(null);
  const active = isActive(run.status);
  const status = runStatusOf(run.status, view.waitingOn !== null);
  // Each finished command and what it printed, in the order it ran (T3 Code's command output panel).
  // Each command the mate ran, in order, its output growing while it runs (T3 Code's command output panel).
  const commands = useMemo(
    () => run.items.flatMap((item) => (item.type === "command_execution" && item.status !== "pending" ? [{ id: item.id, text: commandText(item.input, item.output ?? "", item.status !== "running") }] : [])),
    [run.items],
  );
  // A folder on this computer: your own terminals open there, beside the mate's commands.
  const terminalFolder = row && row.where === "this PC" && !row.placeId.startsWith("repo:") ? row.placeId : null;
  const hasTerminal = workbench && (commands.length > 0 || terminalFolder !== null);
  // A finished run in a project can be undone, once (a GitHub repo's run is undone by closing its PR).
  const [undoing, setUndoing] = useState<"confirm" | "working" | null>(null);
  const [undone, setUndone] = useState<{ restored: string[]; kept: string[] } | null>(null);
  const undoable = run.status === "done" && row !== undefined && !row.placeId.startsWith("repo:");
  const undo = async () => {
    setUndoing("working");
    setProblem(null);
    try {
      setUndone(await run.undo());
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The changes couldn’t be undone.");
    } finally {
      setUndoing(null);
    }
  };
  const folder = useFolderInfo(row && row.where === "this PC" && !row.placeId.startsWith("repo:") ? row.placeId : null);
  // A Git folder on this computer can show more than this run: what isn't committed, the branch, a commit.
  const gitProject = row && folder?.branch ? row.placeId : null;
  const [picked, setPicked] = useState<{ runId: string; source: DiffSource }>({ runId, source: THIS_RUN });
  const source = gitProject && picked.runId === runId ? picked.source : THIS_RUN;
  // A cloud project's files, kept after each run: a Files tab beside the diff.
  const filesProject = row && row.where === "cloud" && !row.placeId.startsWith("repo:") ? row.placeId : null;
  const tab = filesProject && panels.tab === "files" ? "files" : "diff";
  // Publishing is for everyone, not only with coding shown: it's how a site reaches its customers.
  const site = useSite(filesProject);
  const siteNow = siteButton(site.data, Boolean(filesProject && site.error));
  const [siteOpen, setSiteOpen] = useState(false);
  const togglePanel = (next: "diff" | "files") => onPanels(panels.diff && tab === next ? { diff: false } : { diff: true, tab: next });
  const folderDiff = useDiffSource({ projectId: gitProject, runId, source, enabled: workbench && panels.diff && tab === "diff", runDone: run.status === "done" });
  const [base, setBase] = useState<string | null>(null);
  useEffect(() => {
    if (folderDiff.diff && source.kind === "branch") setBase(folderDiff.diff.base);
  }, [folderDiff.diff, source.kind]);
  const showStrip = workbench && row !== undefined && shouldShowContextStrip({ isNewRun: false, isGitRepo: Boolean(folder?.branch), place: row.where });

  const attempt = async (work: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That didn’t go through. Try again.");
    }
  };
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    onDraft("");
    void attempt(async () => {
      if (active) await run.steer(text);
      // A follow-up keeps the run's mode, as a T3 Code thread does.
      else if (onFollowUp && row) await onFollowUp(text, row.permissionMode);
    });
  };
  const canSend = active || onFollowUp !== null;

  return (
    <div data-run-row className="flex h-full min-w-0 animate-fade">
      <div data-run-column className="flex min-w-0 flex-1 flex-col">
        <RunHeader
          run={row ?? { title: "Run", branch: "", where: "cloud", pr: null }}
          repoName={placeName}
          status={status}
          diffOpen={panels.diff && tab === "diff"}
          terminalOpen={panels.terminal && hasTerminal}
          hasTerminal={hasTerminal}
          onToggleDiff={() => togglePanel("diff")}
          files={workbench && filesProject ? { open: panels.diff && tab === "files", onToggle: () => togglePanel("files") } : undefined}
          onToggleTerminal={() => onPanels({ terminal: !panels.terminal })}
          workbench={workbench}
          undo={undoable ? { state: undone || row?.undone ? "undone" : "ready", onUndo: () => setUndoing("confirm") } : undefined}
          site={siteNow ? { button: siteNow, onOpen: () => (siteNow.tone === "failed" ? site.retry() : setSiteOpen(true)) } : undefined}
        />
        {siteOpen && <SiteDialog open onOpenChange={setSiteOpen} projectName={placeName} site={site} />}
        {undone && <UndoNote result={undone} />}
        {undoing && (
          <Dialog open onOpenChange={(open) => !open && undoing === "confirm" && setUndoing(null)} title="Undo these changes?" description="Mates puts back the files this run changed. Any file you’ve changed since stays as it is.">
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" disabled={undoing === "working"} onClick={() => setUndoing(null)}>
                Keep them
              </Button>
              <Button size="sm" disabled={undoing === "working"} onClick={() => void undo()}>
                {undoing === "working" ? "Undoing…" : "Undo"}
              </Button>
            </div>
          </Dialog>
        )}
        {run.error && !run.items.length ? (
          <p className="m-auto max-w-72 text-center text-sm text-ink-soft">{run.error}</p>
        ) : (
          <PanelBoundary key={`timeline:${runId}`}>
          <RunTimeline
            runId={runId}
            state={view}
            mate={mate}
            onAnswer={(approvalId, allow) => void attempt(() => run.answer(approvalId, allow))}
            working={active}
            onOpenFile={workbench ? (path) => onPanels({ diff: true, tab: "diff", focusPath: path }) : undefined}
            composer={
              <ChatComposer
                ref={composerRef}
                draft={draft}
                placeholder={view.waitingOn ? `${mate.name} is waiting on your answer above` : active ? `Tell ${mate.name} something while it works` : canSend ? `Ask ${mate.name} for changes` : `Ask ${mate.name} in chat for a follow-up`}
                busy={active}
                disabled={Boolean(view.waitingOn) || !canSend}
                onDraft={onDraft}
                onSend={send}
                onStop={() => void attempt(run.stop)}
                controls={workbench && row ? <PermissionControl mode={row.permissionMode} /> : undefined}
                tray={showStrip && row ? <ContextTray place={row.where} workspace={folder?.branch ? "Current checkout" : null} branch={folder ? folder.branch : row.branch || null} folder={folder?.path ?? null} /> : undefined}
                footer={problem ? <p className="px-1 text-2xs text-danger-ink">{problem}</p> : undefined}
              />
            }
          />
          </PanelBoundary>
        )}
        {hasTerminal && <TerminalDrawer key={`terminal:${runId}`} open={panels.terminal} commands={commands} projectId={terminalFolder} onClose={() => onPanels({ terminal: false })} />}
      </div>
      <RightPanel
        open={workbench && panels.diff}
        tabs={[{ id: "diff", label: "Diff", icon: "columns" }, ...(filesProject ? [{ id: "files", label: "Files", icon: "folder" as const }] : [])]}
        active={tab}
        onTab={(id) => onPanels({ tab: id === "files" ? "files" : "diff" })}
        onClose={() => onPanels({ diff: false })}
      >
        <PanelBoundary key={`${runId}:${tab}`}>
        {tab === "files" && filesProject ? (
          <FilesPanel projectId={filesProject} open={workbench && panels.diff} runDone={run.status === "done"} wrap={panels.wrap} />
        ) : (
        <DiffPanel
          patches={folderDiff.diff?.patches ?? (source.kind === "run" ? view.patches : [])}
          source={gitProject ? <DiffSourcePicker projectId={gitProject} source={source} base={base} onSource={(next) => setPicked({ runId, source: next })} /> : undefined}
          fromGit={folderDiff.diff !== null}
          loading={folderDiff.loading && source.kind !== "run"}
          empty={emptyText(source, base)}
          notice={folderDiff.error ?? (folderDiff.diff?.truncated ? "This diff is long: showing its first 1,000 files." : null)}
          focusPath={panels.focusPath}
          diffStyle={panels.diffStyle}
          wrap={panels.wrap}
          onDiffStyle={(diffStyle) => onPanels({ diffStyle })}
          onWrap={(wrap) => onPanels({ wrap })}
        />
        )}
        </PanelBoundary>
      </RightPanel>
    </div>
  );
}

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;
const listed = (paths: string[]) => (paths.length > 3 ? `${paths.slice(0, 3).map(fileName).join(", ")} and ${paths.length - 3} more` : paths.map(fileName).join(", "));

/** What an undo did, in a line: what went back, and what stayed because it changed since. */
function UndoNote({ result }: { result: { restored: string[]; kept: string[] } }) {
  const back = result.restored.length === 1 ? "Put back 1 file." : `Put back ${result.restored.length} files.`;
  return (
    <p className="animate-fade border-b border-line px-6 py-2 text-xs text-ink-soft">
      {result.restored.length ? back : "Nothing to put back: the files are already as they were."}
      {result.kept.length > 0 && ` Kept ${listed(result.kept)}, which changed since.`}
    </p>
  );
}

