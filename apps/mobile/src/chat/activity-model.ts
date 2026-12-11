import type { WorkflowCard } from "@expojet/api-contract";
import { activityStatus, runningActivityLabel, type ActivityStatus } from "@muse-clone/client-core";
export { activityStatus, runningActivityLabel, type ActivityStatus, type ActivityMessageStatus } from "@muse-clone/client-core";

export function activityLabel(card: WorkflowCard, status: ActivityStatus) {
  switch (status) {
    case "queued": return "Queued";
    case "running": return runningActivityLabel(card) ?? "Working on your request";
    case "waiting": return "Waiting for your input";
    case "completed": return card.activity?.some(step => step.state === "error" || step.state === "cancelled") ? "Finished with issues" : "Completed";
    case "failed": return "Couldn’t finish";
    case "cancelled": return "Stopped";
    case "unknown": return "Status unavailable";
    case "stopping": return "Stopping…";
  }
}

// Reject unresolved templates rather than exposing internal keys in chat copy.
function displayCopy(value: string | undefined): string | undefined {
  const text = value?.trim();
  if (!text || /[{}]|\bmate_?name\b|^[a-z]+(?:_[a-z]+)+$/i.test(text)) return undefined;
  return text;
}

export function mateActivityHeadline({ mateName, card, status = "running" }: {
  mateName: string;
  card?: WorkflowCard;
  status?: ActivityStatus;
}): string {
  const name = displayCopy(mateName) ?? "Your mate";
  if (card && status !== "running" && status !== "queued") return activityLabel(card, status);
  if (status === "queued") return `${name} is queued`;
  const label = card ? runningActivityLabel(card) : undefined;
  if (!label) return `${name} is on it`;
  if (label.toLocaleLowerCase().startsWith(name.toLocaleLowerCase() + " ") || label.startsWith(`${name}:`)) return label;
  return `${name}: ${label}`;
}

export function activityElapsed(card: WorkflowCard, status: ActivityStatus, now: number): number | null {
  const start = card.startedAt ? Date.parse(card.startedAt) : NaN;
  const end = status === "running" || status === "queued" ? now : card.finishedAt ? Date.parse(card.finishedAt) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.floor((end - start) / 1000);
}

export function activityDuration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`;
}
