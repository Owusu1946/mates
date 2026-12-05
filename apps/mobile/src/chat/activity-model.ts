import type { WorkflowCard } from "@expojet/api-contract";

export type ActivityStatus = NonNullable<WorkflowCard["activityStatus"]> | "unknown" | "stopping";
export type ActivityMessageStatus = { type?: string; reason?: string };

/** A detached transport is not evidence that server-side work was cancelled. */
export function activityStatus(card: WorkflowCard, live: boolean, message?: ActivityMessageStatus): ActivityStatus {
  if (card.activityStatus && !["running", "queued"].includes(card.activityStatus)) return card.activityStatus;
  if (card.phase === "waiting") return "waiting";
  if (card.phase === "error") return card.label === "Stopped" ? "cancelled" : "failed";
  if (card.phase === "done") return "completed";
  if (message?.type === "incomplete" && message.reason === "cancelled") return "stopping";
  if (message?.type === "incomplete" && message.reason === "error") return "unknown";
  if (!live) return "unknown";
  return card.activityStatus === "queued" ? "queued" : "running";
}

export function activityLabel(card: WorkflowCard, status: ActivityStatus) {
  switch (status) {
    case "queued": return "Queued";
    case "running": return card.label || "Working on your request";
    case "waiting": return "Waiting for your input";
    case "completed": return card.activity?.some(step => step.state === "error" || step.state === "cancelled") ? "Finished with issues" : "Completed";
    case "failed": return "Couldn’t finish";
    case "cancelled": return "Stopped";
    case "unknown": return "Status unavailable";
    case "stopping": return "Stopping…";
  }
}

/** Only recorded timestamps can start or finish a clock; malformed dates never reach the UI. */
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
