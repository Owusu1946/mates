import { ACTIVITY_LABELS } from "@muse-clone/client-core";
import { Collapsible } from "@base-ui/react/collapsible";
import { createContext, use, useState } from "react";
import { WorkLogButton, WorkLogList, WorkLogRow } from "../code/WorkLog.tsx";
import { formatElapsed } from "../code/workGroup.logic.ts";
import { AppLogo } from "../components/AppLogo.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import type { Card } from "../data/sampleCrew.ts";
import { tickTextContent } from "../lib/tickTextContent.ts";
import { cn } from "../lib/utils.ts";
import { observeVisibleAnimation } from "../lib/visibleAnimation.ts";
import { activityIcon, activitySummary, workedFor } from "./activity.logic.ts";

export const QuietActivityContext = createContext(true);

type Activity = Extract<Card, { type: "activity" }>;

export function WorkActivity({ card }: { card: Activity }) {
  const quiet = use(QuietActivityContext);
  const [open, setOpen] = useState(false);
  const start = Date.parse(card.startedAt ?? "");

  if (card.state === "running" || card.state === "queued") {
    const current = [...card.steps].reverse().find((step) => step.state === "running") ?? card.steps.at(-1);
    const label = current?.label ?? card.label;
    return (
      <div className="flex min-h-6 min-w-0 animate-fade items-center gap-1.5 px-0.5 text-sm text-ink-soft" role="status">
        <span className="flex size-6 shrink-0 items-center justify-center">
          {current?.app ? <AppLogo name={current.app} slug={current.app} size={16} /> : <Icon name={activityIcon(current)} size={15} className="text-ink-soft" />}
        </span>
        <span ref={observeVisibleAnimation} className="min-w-0 truncate live-shine">
          {label}
        </span>
        {Number.isFinite(start) && <span className="shrink-0 tabular-nums opacity-70" ref={tickTextContent((now) => formatElapsed(now - start), true)} />}
      </div>
    );
  }

  const issues = card.steps.some(step => step.state === "error" || step.state === "cancelled");
  if (quiet && card.state === "completed" && !issues) return null;
  const took = workedFor(card.startedAt, card.finishedAt);
  const summary = activitySummary(card.steps);
  const title = card.state === "completed" ? issues ? "Finished with issues" : took ? `Worked for ${took}` : "Worked on it"
    : card.state === "unknown" ? "Status unavailable" : card.state === "stopping" ? "Stopping…" : ACTIVITY_LABELS[card.state];
  const failed = card.state === "failed" || card.state === "cancelled" || issues;
  if (!card.steps.length) return <p className="px-1 text-sm text-ink-soft">{title}</p>;
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} render={<section aria-label="Work" />}>
      <Collapsible.Trigger
        render={
          <WorkLogButton
            icon={<Icon name={failed ? "alert" : card.state === "completed" ? "check" : "clock"} size={15} className={cn("opacity-80", failed ? "text-danger-ink" : "text-ink-soft")} />}
            label={
              <>
                {title}
                {summary && <span className="opacity-70"> · {summary}</span>}
              </>
            }
            trailing={<Icon name="chevronDown" size={14} className={cn("me-1 shrink-0 text-ink-soft transition-[rotate] duration-150", !open && "-rotate-90")} />}
          />
        }
      />
      <Collapsible.Panel className="motion-disclosure" inert={!open}>
        <div className="ms-1 max-h-[min(18rem,50dvh)] overflow-y-auto border-s border-line ps-2">
          <WorkLogList>
            {card.steps.map((step, index) => (
              <WorkLogRow key={index} icon={step.app ? <AppLogo name={step.app} slug={step.app} size={14} /> : <Icon name={step.state === "done" ? "check" : step.state === "error" || step.state === "cancelled" ? "alert" : step.state === "waiting" ? "clock" : activityIcon(step)} size={14} className="text-ink-soft opacity-80" />} label={step.label} />
            ))}
          </WorkLogList>
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
