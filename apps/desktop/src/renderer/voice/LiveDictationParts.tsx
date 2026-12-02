import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { tickTextContent } from "../lib/tickTextContent.ts";
import { cn } from "../lib/utils.ts";
import { formatClock } from "./holdToTalk.logic.ts";
import type { LiveDictation } from "./useLiveDictation.ts";

const BARS = 14;

/**
 * Your words as you say them, after anything you'd already typed: settled words solid, the phrase
 * still being heard light, and a caret while it listens.
 */
export function LiveDictationText({ dictation, before, className }: { dictation: LiveDictation; before?: string; className?: string }) {
  const { settled, interim, starting } = dictation;
  return (
    <p aria-live="polite" className={cn("wrap-anywhere whitespace-pre-wrap", className)}>
      {before && <span>{before.trimEnd()} </span>}
      {settled && <span className="text-ink">{settled} </span>}
      {interim && <span className="text-ink-soft">{interim}</span>}
      {!settled && !interim && <span className="text-ink-soft">{starting ? "Opening the mic…" : "Listening…"}</span>}
      <span aria-hidden="true" className="ml-0.5 inline-block h-[1.1em] w-0.5 translate-y-[0.2em] animate-pulse rounded-full bg-brand" />
    </p>
  );
}

/** The meter follows how loud you are; the clock counts up from when it started listening. */
export function LiveMeter({ dictation }: { dictation: LiveDictation }) {
  const { level, startedAt } = dictation;
  return (
    <span className="flex shrink-0 items-center gap-2.5">
      <span aria-hidden="true" className="flex h-5 items-center gap-[3px]">
        {Array.from({ length: BARS }, (_, index) => {
          // A little shape across the bars so a single level still looks like a voice.
          const shape = 0.35 + 0.65 * Math.abs(Math.sin(index * 1.7));
          return <span key={index} className="w-[3px] rounded-full bg-brand transition-[height] duration-100" style={{ height: `${Math.max(12, Math.round(level * shape * 100))}%` }} />;
        })}
      </span>
      {startedAt !== null && <span ref={tickTextContent((now) => formatClock(now - startedAt), true)} className="font-mono text-xs text-ink-soft tabular-nums" />}
    </span>
  );
}

/** Cancel and the meter: the left of a dictating bar. Done or Send goes on the right. */
export function LiveDictationControls({ dictation, onCancel }: { dictation: LiveDictation; onCancel: () => void }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <Button size="icon-sm" variant="ghost-muted" aria-label="Cancel dictation" title="Cancel (Esc)" onClick={onCancel}>
        <Icon name="x" />
      </Button>
      <LiveMeter dictation={dictation} />
    </div>
  );
}
