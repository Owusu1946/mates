import { use, useCallback, useEffect, useMemo, useState } from "react";
import { DiffStat } from "../../code/DiffStat.tsx";
import { runLine, shortDuration, type RunLineTone } from "@muse-clone/code-core/timeline";
import { FlipText } from "../../components/ui/FlipText.tsx";
import { Icon, type IconName } from "../../components/ui/Icon.tsx";
import type { Card } from "../../data/sampleCrew.ts";
import { cn } from "../../lib/utils.ts";
import { useCodeRun, useOpenApp } from "../../remote/code.ts";
import { useSite } from "../../remote/codeSite.ts";
import { addressOf } from "../../code/site.logic.ts";
import { OpenPageContext } from "../openPage.ts";
import { OpenRunContext } from "../openRun.ts";
import { QuietAction } from "./CardParts.tsx";

/**
 * A coding run in the chat as one quiet line, not a card: what it's doing now, in words that flip
 * over as they change and shimmer while it works, then what it did, with its files. It follows the
 * run live, so it's never a stale snapshot. Clicking it opens the run.
 */

const GLYPH: Record<RunLineTone, { icon: IconName; className: string }> = {
  working: { icon: "terminal", className: "text-ink-soft" },
  waiting: { icon: "shield", className: "text-caution-ink" },
  done: { icon: "check", className: "text-ok-ink" },
  failed: { icon: "alert", className: "text-danger-ink" },
  stopped: { icon: "square", className: "text-ink-soft" },
};

const FILES_SHOWN = 4;
/**
 * Runs seen working in this session. A run's line moves to its newest message, so the line that saw
 * the work isn't the one that sees it finish; this is how the second knows to open the app.
 */
const seenWorking = new Set<string>();
const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

export function RunLine({ card, mateName }: { card: Extract<Card, { type: "run" }>; mateName: string }) {
  const openRun = use(OpenRunContext);
  const run = useCodeRun(card.runId);
  const [answering, setAnswering] = useState(false);
  const line = useMemo(() => runLine(run.items, run.status, card.project, card.pr ?? null), [run.items, run.status, card.project, card.pr]);
  const glyph = GLYPH[line.tone];
  // Until the run's items arrive, it's getting going.
  const text = !run.loaded ? `Working in ${card.project}` : line.tone === "waiting" ? `${mateName} ${line.text}` : line.text;
  const working = !run.loaded || line.tone === "working";

  // A project's app opens beside the chat; outside one, a cloud app opens in your browser.
  const openPage = use(OpenPageContext);
  const show = useCallback((link: string) => (openPage ? openPage(link) : void window.open(link, "_blank")), [openPage]);
  const openApp = useOpenApp(show);
  const [opening, setOpening] = useState(false);
  const [appProblem, setAppProblem] = useState<string | null>(null);
  const open = useCallback(
    async (quiet: boolean) => {
      if (!card.projectId) return;
      setOpening(true);
      setAppProblem(null);
      try {
        await openApp(card.projectId);
      } catch (error) {
        // An automatic open says nothing when it can't (a project with no app); one you asked for does.
        if (!quiet) setAppProblem(error instanceof Error ? error.message : "The app couldn’t start.");
      } finally {
        setOpening(false);
      }
    },
    [card.projectId, openApp],
  );
  // When you saw it finish, the app opens by itself, once: an old run never pops open.
  useEffect(() => {
    if (!run.loaded) return;
    if (line.tone === "working" || line.tone === "waiting") seenWorking.add(card.runId);
    else if (seenWorking.delete(card.runId) && line.tone === "done") void open(true);
  }, [line.tone, run.loaded, open, card.runId]);

  // A live site the run changed can be updated from here; the line follows it until it's live.
  const site = useSite(card.projectId ?? null, line.tone === "done" && Boolean(card.projectId));
  const published = site.data?.site ?? null;
  const [publishProblem, setPublishProblem] = useState<string | null>(null);
  const publishUpdate = async () => {
    setPublishProblem(null);
    const result = await site.publish();
    if ("error" in result) setPublishProblem(result.error);
  };

  const answer = async (allow: boolean) => {
    if (!line.approval || answering) return;
    setAnswering(true);
    await run.answer(line.approval.id, allow).catch(() => undefined);
    setAnswering(false);
  };

  return (
    <div className="flex min-w-0 flex-col gap-1 px-0.5">
      <button
        type="button"
        onClick={() => openRun(card.runId)}
        className="group flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-full text-xs text-ink-soft outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
        aria-label={`${text}. Open the run.`}
      >
        <Icon name={glyph.icon} size={14} className={cn("shrink-0", glyph.className)} />
        <FlipText value={text}>
          <span className={cn(working && "shimmer")}>{text}</span>
        </FlipText>
        {!working && line.seconds !== null && <span className="shrink-0">· {shortDuration(line.seconds)}</span>}
        <Icon name="chevronRight" size={12} className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </button>
      {line.tone === "waiting" && (
        <div className="-ms-1.5 flex items-center gap-0.5 ps-5">
          <QuietAction onClick={() => void answer(true)}>Allow</QuietAction>
          <QuietAction tone="danger" onClick={() => void answer(false)}>
            Don’t
          </QuietAction>
        </div>
      )}
      {line.tone === "done" && card.projectId && (
        <div className="-ms-1.5 flex min-w-0 items-center gap-1 ps-5">
          {opening ? (
            <span className="shimmer px-1.5 py-0.5 text-xs font-medium">Opening the app…</span>
          ) : (
            <QuietAction onClick={() => void open(false)}>Open app</QuietAction>
          )}
          {published?.status === "publishing" ? (
            <span className="shimmer px-1.5 py-0.5 text-xs font-medium">Publishing…</span>
          ) : published?.status === "live" && published.behind ? (
            <QuietAction onClick={() => void publishUpdate()}>Publish update</QuietAction>
          ) : published?.status === "live" ? (
            <a href={published.url} target="_blank" rel="noreferrer" className="truncate rounded-full px-1.5 py-0.5 text-xs font-medium text-ink-soft hover:bg-hover-fill hover:text-ink">
              Live at {addressOf(published.url)}
            </a>
          ) : null}
          {appProblem && <span className="truncate text-2xs text-danger-ink">{appProblem}</span>}
          {publishProblem && <span className="truncate text-2xs text-danger-ink">{publishProblem}</span>}
        </div>
      )}
      {!working && line.files.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 ps-5">
          {line.files.slice(0, FILES_SHOWN).map((file) => (
            <button
              key={file.path}
              type="button"
              title={file.path}
              onClick={() => openRun(card.runId)}
              className="flex min-w-0 items-center gap-1.5 rounded-full font-mono text-2xs text-ink-soft outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
            >
              <span className="truncate">{fileName(file.path)}</span>
              <DiffStat additions={file.additions} deletions={file.deletions} />
            </button>
          ))}
          {line.files.length > FILES_SHOWN && <span className="text-2xs text-ink-soft">and {line.files.length - FILES_SHOWN} more</span>}
        </div>
      )}
    </div>
  );
}
