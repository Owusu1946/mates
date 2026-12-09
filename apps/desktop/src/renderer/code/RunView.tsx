import type { ComposerEditorHandle } from "../chat/ComposerEditor.tsx";
import { useMemo, useState, type Ref } from "react";
import { ChatComposer } from "../chat/ChatComposer.tsx";
import { PanelBoundary } from "../components/PanelBoundary.tsx";
import type { Mate } from "../data/sampleCrew.ts";
import { useCodeRun } from "../remote/code.ts";
import { ContextTray, PermissionControl } from "./ContextStrip.tsx";
import { shouldShowContextStrip, type PermissionMode } from "./contextStrip.logic.ts";
import { DiffPanel, type DiffStyle } from "./DiffPanel.tsx";
import { isActive, liveRun, runStatusOf } from "./liveRun.logic.ts";
import { RightPanel } from "./RightPanel.tsx";
import { RunHeader } from "./RunHeader.tsx";
import type { RunRow } from "./runItems.ts";
import { RunTimeline } from "./RunTimeline.tsx";
import { TerminalDrawer } from "./TerminalDrawer.tsx";
import { useFolderInfo } from "./useFolderInfo.ts";

export type CodePanels = { diff: boolean; terminal: boolean; diffStyle: DiffStyle; wrap: boolean; focusPath: string | null };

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

const COMMANDS = [{ id: "commands", label: "Commands" }];

export function RunView({ runId, row, placeName, mate, panels, onPanels, draft, onDraft, onFollowUp, composerRef, workbench }: RunViewProps) {
  const run = useCodeRun(runId);
  const view = useMemo(() => liveRun(run.items, run.status), [run.items, run.status]);
  const [problem, setProblem] = useState<string | null>(null);
  const active = isActive(run.status);
  const status = runStatusOf(run.status, view.waitingOn !== null);
  // Each finished command and what it printed, in the order it ran (T3 Code's command output panel).
  const commands = useMemo(
    () => run.items.flatMap((item) => (item.type === "command_execution" && item.status !== "running" && item.status !== "pending" ? [`\x1b[2m$ ${item.input}\x1b[0m\r\n${(item.output ?? "").replace(/\r?\n/g, "\r\n")}\r\n`] : [])),
    [run.items],
  );
  const hasTerminal = workbench && commands.length > 0;
  const folder = useFolderInfo(row && row.where === "this PC" && !row.placeId.startsWith("repo:") ? row.placeId : null);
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
          diffOpen={panels.diff}
          terminalOpen={panels.terminal && hasTerminal}
          hasTerminal={hasTerminal}
          onToggleDiff={() => onPanels({ diff: !panels.diff })}
          onToggleTerminal={() => onPanels({ terminal: !panels.terminal })}
          workbench={workbench}
        />
        {run.error && !run.items.length ? (
          <p className="m-auto max-w-72 text-center text-sm text-ink-soft">{run.error}</p>
        ) : (
          <PanelBoundary key={runId}>
          <RunTimeline
            runId={runId}
            state={view}
            mate={mate}
            onAnswer={(approvalId, allow) => void attempt(() => run.answer(approvalId, allow))}
            onOpenFile={workbench ? (path) => onPanels({ diff: true, focusPath: path }) : undefined}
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
        {hasTerminal && <TerminalDrawer key={runId} open={panels.terminal} terminals={COMMANDS} output={{ commands }} onClose={() => onPanels({ terminal: false })} />}
      </div>
      <RightPanel open={workbench && panels.diff} tabs={[{ id: "diff", label: "Diff", icon: "columns" }]} active="diff" onClose={() => onPanels({ diff: false })}>
        <PanelBoundary key={runId}>
        <DiffPanel
          patches={view.patches}
          focusPath={panels.focusPath}
          diffStyle={panels.diffStyle}
          wrap={panels.wrap}
          onDiffStyle={(diffStyle) => onPanels({ diffStyle })}
          onWrap={(wrap) => onPanels({ wrap })}
        />
        </PanelBoundary>
      </RightPanel>
    </div>
  );
}
