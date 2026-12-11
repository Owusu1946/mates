import type { ActivityStep } from "@muse-clone/client-core";
import { formatElapsed } from "../code/workGroup.logic.ts";


export type ActivityIcon = "search" | "eye" | "wrench";

export function activityIcon(step: Pick<ActivityStep, "operation"> | undefined): ActivityIcon {
  return step?.operation?.kind === "search" ? "search" : step?.operation?.kind === "read" ? "eye" : "wrench";
}

export function activitySummary(steps: readonly ActivityStep[]): string {
  const searches = steps.filter(step => step.operation?.kind === "search").length;
  const read = steps.reduce((total, step) => total + (step.operation?.kind === "read" ? step.operation.sourceCount : 0), 0);
  return [searches ? (searches === 1 ? "searched once" : `searched ${searches} times`) : "", read ? `read ${read === 1 ? "1 source" : `${read} sources`}` : ""].filter(Boolean).join(" · ");
}

export function workedFor(startedAt: string | undefined, finishedAt: string | undefined): string | null {
  const start = Date.parse(startedAt ?? "");
  const end = Date.parse(finishedAt ?? "");
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return formatElapsed(Math.max(1000, end - start));
}
