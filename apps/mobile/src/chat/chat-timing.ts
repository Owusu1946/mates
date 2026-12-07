let pendingSendAt: number | null = null;
const startedByRun = new Map<string, number>();

export function markSendTapped() {
  pendingSendAt = performance.now();
}

export function bindRunTiming(runId: string) {
  if (pendingSendAt === null) return;
  if (startedByRun.size >= 20) startedByRun.delete(startedByRun.keys().next().value!);
  startedByRun.set(runId, pendingSendAt);
  pendingSendAt = null;
}

export function takeFirstTextLayoutMs(runId: string) {
  const startedAt = startedByRun.get(runId);
  if (startedAt === undefined) return null;
  startedByRun.delete(runId);
  const elapsed = Math.round(performance.now() - startedAt);
  return elapsed >= 0 && elapsed <= 600_000 ? elapsed : null;
}
