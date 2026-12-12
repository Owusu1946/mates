export type RunStatus = "queued" | "running" | "waiting" | "completed" | "failed" | "cancelled";
export type ActivityOperation = { kind: "search"; query: string } | { kind: "read"; sourceCount: number };
export type ActivityStep = {
  label: string;
  state: "running" | "done" | "waiting" | "error" | "cancelled" | "observed";
  app?: string;
  startedAt?: string;
  operation?: ActivityOperation;
};

export type ActivityCard = {
  kind: string;
  phase: "running" | "done" | "error" | "waiting";
  label: string;
  activity?: ActivityStep[];
  activityStatus?: RunStatus;
  startedAt?: string;
  finishedAt?: string;
};

export const ACTIVITY_LABELS = {
  queued: "Queued", running: "Working on your request", waiting: "Waiting for your input",
  completed: "Completed", failed: "Couldn’t finish", cancelled: "Stopped",
} satisfies Record<RunStatus, string>;

export const isActivityStatus = (value: unknown): value is RunStatus => typeof value === "string" && Object.hasOwn(ACTIVITY_LABELS, value);

export type ActivityStatus = RunStatus | "unknown" | "stopping";
export type ActivityMessageStatus = { type?: string; reason?: string };

export function activityStatus(card: ActivityCard, live: boolean, message?: ActivityMessageStatus): ActivityStatus {
  if (card.activityStatus && !["running", "queued"].includes(card.activityStatus)) return card.activityStatus;
  if (card.phase === "waiting") return "waiting";
  if (card.phase === "error") return card.label === "Stopped" ? "cancelled" : "failed";
  if (card.phase === "done") return "completed";
  if (message?.type === "incomplete" && message.reason === "cancelled") return "stopping";
  if (message?.type === "incomplete" && message.reason === "error") return "unknown";
  if (!live) return "unknown";
  return card.activityStatus === "queued" ? "queued" : "running";
}

// Reject unresolved templates rather than exposing internal keys in chat copy.
function displayCopy(value: string | undefined): string | undefined {
  const text = value?.trim();
  if (!text || /[{}]|\bmate_?name\b|^[a-z]+(?:_[a-z]+)+$/i.test(text)) return undefined;
  return text;
}

export function runningActivityLabel(card: ActivityCard): string | undefined {
  const useful = (value: string | undefined) => {
    const label = displayCopy(value);
    return label && !/^(working on your request|queued|waiting for your input|completed|stopped|couldn’t finish)[.…]*$/i.test(label) ? label : undefined;
  };
  // Only a current step can describe live work. Completed steps stay in the timeline.
  const step = card.activity?.findLast(step => step.state === "running" && useful(step.label));
  return useful(step?.label) ?? useful(card.label);
}


export function activityCard<const T extends ActivityCard>(card: T, status: RunStatus, at?: string) {
  const { finishedAt: _previousEnd, ...previous } = card;
  const active = status === "queued" || status === "running";
  const stepState: ActivityStep["state"] = status === "completed" ? "done" : status === "failed" ? "error" : status === "cancelled" ? "cancelled" : status === "waiting" || status === "queued" ? "waiting" : "running";
  const activity = card.activity?.map(step => step.state === "running" || step.state === "waiting" ? { ...step, state: stepState } : step);
  const phase: ActivityCard["phase"] = active ? "running" : status === "completed" ? "done" : status === "waiting" ? "waiting" : "error";
  return {
    ...previous, activityStatus: status, phase,
    label: status === "running" ? runningActivityLabel({ ...card, activity }) ?? ACTIVITY_LABELS.running : ACTIVITY_LABELS[status],
    ...(!active && at ? { finishedAt: at } : {}),
    ...(activity ? { activity } : {}),
  };
}

export function mergeActivity<T extends ActivityCard>(previous: T, next: T): T {
  if (previous.kind !== "step" || next.kind !== "step" || !previous.activity?.length || !next.activity) return next;
  const segment = Date.parse(next.startedAt ?? "");
  const first = Date.parse(previous.startedAt ?? "");
  if (!Number.isFinite(segment) || !Number.isFinite(first) || segment <= first) return next;
  const earlier = previous.activity.filter(step => !step.startedAt || !Number.isFinite(Date.parse(step.startedAt)) || Date.parse(step.startedAt) < segment)
    .map(step => step.state === "running" || step.state === "waiting" ? { ...step, state: "observed" as const } : step);
  return { ...next, startedAt: previous.startedAt, activity: [...earlier, ...next.activity] };
}


const cardOf = (part: Record<string, unknown>) => part.type === "tool-call" && part.result && typeof part.result === "object" ? part.result as ActivityCard : undefined;
const isFallback = (part: Record<string, unknown>) => cardOf(part)?.kind === "step" && typeof part.toolCallId === "string" && (part.toolCallId.startsWith("run_activity_") || part.toolCallId.startsWith("queued_"));
const earlierStart = (...values: (string | undefined)[]) => values.filter((value): value is string => !!value && Number.isFinite(Date.parse(value))).sort((a, b) => Date.parse(a) - Date.parse(b))[0];

// Both persisted events and legacy client snapshots enter through this normaliser.
export function runActivity(content: Record<string, unknown>[], id: string, status: RunStatus, startedAt?: string, at?: string) {
  const fallback = content.findLast(isFallback);
  const previousFallback = fallback && cardOf(fallback);
  const observed = content.filter(part => !isFallback(part));
  const lastStage = observed.findLast(part => { const card = cardOf(part); return card?.kind === "step" && (card.activityStatus || card.activity?.length); });
  const result = observed.map(part => {
    const card = cardOf(part);
    if (card?.kind !== "step") return part;
    const resumed = part === lastStage && status === "running" && card.phase === "waiting" && !!card.finishedAt && !!startedAt && Date.parse(card.finishedAt) <= Date.parse(startedAt);
    if (card.phase !== "running" && !resumed && !(part === lastStage && !card.activityStatus)) return part;
    return { ...part, result: activityCard({ ...card, startedAt: earlierStart(card.startedAt, previousFallback?.startedAt, startedAt) }, status, card.activityStatus === status ? card.finishedAt ?? at : at) };
  });
  if (!result.some(part => cardOf(part)?.kind === "step" && cardOf(part)?.activityStatus === status)) {
    const finishedAt = previousFallback?.activityStatus === status ? previousFallback.finishedAt : undefined;
    result.unshift({ type: "tool-call", toolCallId: `run_activity_${id}`, toolName: "cooper_workflow", args: {}, argsText: "{}",
      result: activityCard({ ...previousFallback, kind: "step", phase: "running", label: previousFallback?.label ?? ACTIVITY_LABELS[status], startedAt: earlierStart(previousFallback?.startedAt, startedAt) }, status, finishedAt ?? at) });
  }
  return result;
}
