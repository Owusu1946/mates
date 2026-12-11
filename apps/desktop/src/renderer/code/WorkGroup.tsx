import { Collapsible } from "@base-ui/react/collapsible";
import { memo, useState } from "react";
import { Icon } from "../components/ui/Icon.tsx";
import type { Step } from "../data/sampleRuns.ts";
import { tickTextContent } from "../lib/tickTextContent.ts";
import { observeVisibleAnimation } from "../lib/visibleAnimation.ts";
import { cn } from "../lib/utils.ts";
import { LiveThought } from "./LiveThought.tsx";
import type { LiveGroup } from "./runPlayer.logic.ts";
import { StepIcon, StepLabel, WorkEntryRow } from "./WorkEntryRow.tsx";
import { WorkLogButton, WorkLogList } from "./WorkLog.tsx";
import { formatElapsed, groupIcon, groupSummary } from "./workGroup.logic.ts";

function StepList({ steps }: { steps: Step[] }) {
  return (
    <div className="ms-1 max-h-[min(18rem,50dvh)] overflow-y-auto border-s border-line ps-2">
      <WorkLogList>
        {steps.map((step) => (
          <WorkEntryRow key={step.id} step={step} />
        ))}
      </WorkLogList>
    </div>
  );
}

export const WorkGroup = memo(function WorkGroup({ steps, durationMs }: { steps: Step[]; durationMs: number }) {
  const [open, setOpen] = useState(false);
  const summary = groupSummary(steps);
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} render={<section aria-label="Work" />}>
      <Collapsible.Trigger render={<WorkLogButton
        icon={<Icon name={groupIcon(steps)} size={16} className="text-ink-soft opacity-80" />}
        label={
          <>
            Worked for {formatElapsed(durationMs)}
            {summary && <span className="opacity-70"> · {summary}</span>}
          </>
        }
        trailing={<Icon name="chevronDown" size={14} className={cn("me-1 shrink-0 text-ink-soft transition-[rotate] duration-150", !open && "-rotate-90")} />}
      />} />
      <Collapsible.Panel className="motion-disclosure" inert={!open}>
        <StepList steps={steps} />
      </Collapsible.Panel>
    </Collapsible.Root>
  );
});

export function LiveWorkGroup({ group }: { group: LiveGroup }) {
  const [open, setOpen] = useState(true);
  const { startedAt, steps, current } = group;
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} render={<section aria-label="Working" />} className="flex flex-col">
      <Collapsible.Trigger
        disabled={!steps.length}
        className="flex h-6 w-fit items-center gap-1.5 rounded-md px-1 text-sm text-ink-soft tabular-nums outline-none transition-colors hover:not-disabled:text-ink focus-visible:ring-2 focus-visible:ring-brand/70"
      >
        <span>
          Working for <span ref={tickTextContent((now) => formatElapsed(now - startedAt), true)} />
        </span>
        {steps.length > 0 && (
          <>
            <span className="opacity-70">· {steps.length === 1 ? "1 step" : `${steps.length} steps`}</span>
            <Icon name="chevronDown" size={14} className={cn("transition-[rotate] duration-150", !open && "-rotate-90")} />
          </>
        )}
      </Collapsible.Trigger>
      {steps.length > 0 && (
        <Collapsible.Panel className="motion-disclosure" inert={!open}>
          <StepList steps={steps} />
        </Collapsible.Panel>
      )}
      {current?.thought && <LiveThought key={current.id} thought={current.thought} ms={current.ms} />}
      {current && !current.thought && (
        <div key={current.id} className="flex min-h-6 min-w-0 animate-fade items-center gap-1.5 px-0.5 text-sm leading-relaxed" role="status">
          <span className="flex size-6 shrink-0 items-center justify-center">
            <StepIcon step={current} highlighted />
          </span>
          <span ref={observeVisibleAnimation} className="min-w-0 truncate">
            <StepLabel step={current} className="live-shine" />
          </span>
        </div>
      )}
    </Collapsible.Root>
  );
}
