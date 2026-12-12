import type { Step, StepKind } from "./runItems.ts";

export type StepIcon = "brain" | "eye" | "search" | "pen" | "terminal" | "wrench";

const ICON_FOR: Record<StepKind, StepIcon> = { think: "brain", read: "eye", search: "search", edit: "pen", command: "terminal", tool: "wrench" };

export const stepIcon = (kind: StepKind): StepIcon => ICON_FOR[kind];

export function groupIcon(steps: Step[]): StepIcon {
  const kinds = new Set(steps.map((step) => step.kind));
  return kinds.size === 1 ? ICON_FOR[steps[0]!.kind] : "wrench";
}

export { formatElapsed, groupSummary } from "@muse-clone/code-core/timeline";
