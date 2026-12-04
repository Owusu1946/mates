import type { WorkflowCard } from "./integrations.js";

type Status = NonNullable<WorkflowCard["activityStatus"]>;
const labels: Record<Status, string> = {
  queued: "Queued", running: "Working on your request", waiting: "Waiting for your input",
  completed: "Completed", failed: "Couldn’t finish", cancelled: "Stopped",
};

/** Preserve observed history; a pause, failure or cancellation is never a success. */
export function activityCard(card: WorkflowCard, status: Status, at: string): WorkflowCard {
  const { finishedAt: _previousEnd, ...previous } = card;
  const active = status === "queued" || status === "running";
  const stepState = status === "completed" ? "done" : status === "failed" ? "error" : status === "cancelled" ? "cancelled" : status === "waiting" ? "waiting" : "running";
  return {
    ...previous, activityStatus: status,
    phase: active ? "running" : status === "completed" ? "done" : status === "waiting" ? "waiting" : "error",
    label: status === "running" ? card.label : labels[status],
    ...(active ? {} : { finishedAt: at }),
    ...(card.activity ? { activity: card.activity.map(step => step.state === "done" || step.state === "error" || step.state === "cancelled" ? step : { ...step, state: stepState }) } : {}),
  };
}

/** Stored with the message and SSE/poll snapshots so reopening a chat keeps its real outcome. */
export function runActivity(content: Record<string, unknown>[], id: string, status: Status, startedAt: string, at: string) {
  const fallbackId = `run_activity_${id}`;
  const hasHistory = content.some(part => part.type === "tool-call" && (part.result as WorkflowCard | undefined)?.kind === "step" && part.toolCallId !== fallbackId && (!!(part.result as WorkflowCard).activity?.length || !!(part.result as WorkflowCard).activityStatus));
  const result = content.filter(part => !(hasHistory && part.toolCallId === fallbackId)).map(part => {
    const card = part.result as WorkflowCard | undefined;
    if (part.type !== "tool-call" || card?.kind !== "step") return part;
    if (part.toolCallId !== fallbackId && card.phase !== "running") return part;
    return { ...part, result: activityCard(card, status, at) };
  });
  if (!hasHistory && !result.some(part => part.toolCallId === fallbackId)) {
    result.unshift({ type: "tool-call", toolCallId: fallbackId, toolName: "cooper_workflow", args: {}, argsText: "{}",
      result: activityCard({ kind: "step", phase: "running", label: labels[status], startedAt }, status, at) });
  }
  return result;
}
