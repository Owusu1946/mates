import type { ComposerEditorHandle } from "../chat/ComposerEditor.tsx";
import { useState, type Ref } from "react";
import { ChatComposer } from "../chat/ChatComposer.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { useOpenApp } from "../remote/code.ts";
import { ContextTray, PermissionControl } from "./ContextStrip.tsx";
import { DEFAULT_PERMISSION_MODE, type PermissionMode } from "./contextStrip.logic.ts";
import type { CodePlace, RunRow } from "./runItems.ts";
import { RunStatusDot } from "./RunStatusDot.tsx";
import { useFolderInfo } from "./useFolderInfo.ts";

type RepoPageProps = {
  place: CodePlace;
  runs: RunRow[];
  mateName: string;
  draft: string;
  onDraft: (text: string) => void;
  /** Starts work here; only projects take it, a GitHub repo's runs start from chat. */
  onStart: ((task: string, mode: PermissionMode) => Promise<void>) | null;
  onOpenRun: (runId: string) => void;
  composerRef: Ref<ComposerEditorHandle>;
};

const STATUS_TEXT = { working: "Working", waiting: "Needs you", done: "Done", ready: "Stopped", failed: "Couldn’t finish" } as const;

export function RepoPage({ place, runs, mateName, draft, onDraft, onStart, onOpenRun, composerRef }: RepoPageProps) {
  const [busy, setBusy] = useState(false);
  // The project's app, any time: on this computer it opens beside your chats, a cloud app in your browser.
  const openApp = useOpenApp((link) => void window.open(link, "_blank"));
  const [opening, setOpening] = useState(false);
  const [appProblem, setAppProblem] = useState<string | null>(null);
  const showApp = async () => {
    setOpening(true);
    setAppProblem(null);
    try {
      await openApp(place.id);
    } catch (error) {
      setAppProblem(error instanceof Error ? error.message : "The app couldn’t start.");
    } finally {
      setOpening(false);
    }
  };
  // T3 Code's default for new work; you pick per run.
  const [mode, setMode] = useState<PermissionMode>(DEFAULT_PERMISSION_MODE);
  const folder = useFolderInfo(place.kind === "project" && place.where === "this PC" ? place.id : null);
  const [problem, setProblem] = useState<string | null>(null);
  const start = async () => {
    const task = draft.trim();
    if (!task || !onStart || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await onStart(task, mode);
      onDraft("");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That didn’t start. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex h-full animate-fade flex-col">
      <header className="workspace-page-header flex h-13 shrink-0 items-center gap-2.5 border-b border-line px-6">
        <Icon name={place.kind === "repo" ? "branch" : "folder"} size={18} className="text-ink-soft" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{place.name}</h2>
          <p className="flex items-center gap-1.5 text-2xs text-ink-soft">
            <Icon name={place.where === "cloud" ? "cloud" : "monitor"} size={12} />
            {place.where === "cloud" ? "Cloud" : "This PC"}
            <span aria-hidden="true">·</span>
            {place.kind === "repo" ? "GitHub repo" : "Project"}
          </p>
        </div>
        {place.kind === "project" && (
          <div className="flex min-w-0 items-center gap-2">
            {appProblem && <span className="truncate text-2xs text-danger-ink">{appProblem}</span>}
            <Button variant="outline" size="sm" icon="play" disabled={opening} onClick={() => void showApp()}>
              {opening ? "Opening…" : "Open app"}
            </Button>
          </div>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* T3 Code's new thread: the question and the composer in the middle of the page, the runs below. */}
        <div className="flex min-h-full flex-col">
          {onStart ? (
            <div className="flex flex-1 flex-col justify-center gap-7 py-12">
              <h1 className="px-6 text-center text-3xl font-medium tracking-tight text-balance">
                What should we build in{" "}
                <span className="underline decoration-ink-soft decoration-dotted decoration-1 underline-offset-[6px]" title={folder?.path ?? place.name}>
                  {place.name}
                </span>
                ?
              </h1>
              <ChatComposer
                ref={composerRef}
                draft={draft}
                placeholder={`Ask ${mateName} for changes, or describe what to build`}
                busy={busy}
                onDraft={onDraft}
                onSend={() => void start()}
                onStop={() => {}}
                controls={<PermissionControl mode={mode} onChange={setMode} />}
                tray={<ContextTray place={place.where} workspace={folder?.branch ? "Current checkout" : null} branch={folder?.branch ?? null} folder={folder?.path ?? null} />}
                footer={problem ? <p className="px-1 text-2xs text-danger-ink">{problem}</p> : undefined}
              />
            </div>
          ) : (
            <p className="flex flex-1 items-center justify-center px-6 text-center text-sm text-ink-soft">Ask {mateName} in chat to work in {place.name}; its runs show here.</p>
          )}
          {runs.length > 0 && (
            <section className="mx-auto flex w-full max-w-(--chat-max-width) flex-col gap-1 px-6 pb-10">
              <h2 className="px-2 pb-1 text-2xs font-medium text-ink-soft">Runs</h2>
              {runs.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => onOpenRun(run.id)}
                  className="flex h-11 items-center gap-3 rounded-surface px-2 text-left outline-none transition-colors hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
                >
                  <RunStatusDot status={run.status} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{run.title}</span>
                    <span className="block truncate font-mono text-2xs text-ink-soft">{run.branch}</span>
                  </span>
                  <span className="text-xs text-ink-soft">{run.pr ? `#${run.pr}` : STATUS_TEXT[run.status]}</span>
                </button>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
