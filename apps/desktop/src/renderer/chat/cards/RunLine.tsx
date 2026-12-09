import { use, useMemo, useState } from "react";
import { DiffStat } from "../../code/DiffStat.tsx";
import { runLine, shortDuration, type RunLineTone } from "../../code/runLine.logic.ts";
import { FlipText } from "../../components/ui/FlipText.tsx";
import { Icon, type IconName } from "../../components/ui/Icon.tsx";
import type { Card } from "../../data/sampleCrew.ts";
import { cn } from "../../lib/utils.ts";
import { useCodeRun } from "../../remote/code.ts";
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
        className="group flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-md text-xs text-ink-soft outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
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
      {!working && line.files.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 ps-5">
          {line.files.slice(0, FILES_SHOWN).map((file) => (
            <button
              key={file.path}
              type="button"
              title={file.path}
              onClick={() => openRun(card.runId)}
              className="flex min-w-0 items-center gap-1.5 rounded-md font-mono text-2xs text-ink-soft outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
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
