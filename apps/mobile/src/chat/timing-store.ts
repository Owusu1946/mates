import type { PerformanceOutcome, PerformanceStage } from "@expojet/api-contract";

type Sample = { start: number; text: boolean; useful: boolean; terminal: boolean };
type Emit = (stage: PerformanceStage, elapsedMs: number, outcome: PerformanceOutcome, ref?: string) => void;
const MAX_AGE_MS = 600_000;

/** Monotonic, bounded, session-only observations. Recovered runs have no fabricated send time. */
export function createChatTimings(now: () => number, emit: Emit) {
  let pending: number | null = null;
  let navigation: number | null = null;
  const runs = new Map<string, Sample>();
  const elapsed = (start: number) => {
    const ms = Math.round(now() - start);
    return Number.isFinite(ms) && ms >= 0 && ms <= MAX_AGE_MS ? ms : null;
  };
  const report = (stage: PerformanceStage, ms: number, outcome: PerformanceOutcome, ref?: string) => {
    try { emit(stage, ms, outcome, ref); } catch { /* Optional telemetry cannot fail a user action. */ }
  };
  const sample = (id: string) => {
    const value = runs.get(id);
    if (value && elapsed(value.start) === null) { runs.delete(id); return undefined; }
    return value;
  };
  return {
    markSend() { pending = now(); },
    bind(id: string) {
      if (pending === null) return;
      if (runs.size >= 20) runs.delete(runs.keys().next().value!);
      if (elapsed(pending) !== null) runs.set(id, { start: pending, text: false, useful: false, terminal: false });
      pending = null;
    },
    firstText(id: string) {
      const value = sample(id);
      if (!value || value.text) return null;
      value.text = true;
      return elapsed(value.start);
    },
    firstUseful(id: string) {
      const value = sample(id);
      if (!value || value.useful) return;
      value.useful = true;
      const ms = elapsed(value.start);
      if (ms !== null) report("send_first_useful", ms, "ok", id);
    },
    terminal(id: string, status: string) {
      const value = sample(id);
      const outcome: PerformanceOutcome | null = status === "completed" ? "ok" : status === "waiting" ? "waiting" : status === "failed" ? "error" : status === "cancelled" ? "cancelled" : null;
      if (!value || value.terminal || outcome === null) return;
      value.terminal = true;
      const ms = elapsed(value.start);
      if (ms !== null) report("send_terminal", ms, outcome, id);
      // Retain the bounded sample: terminal delivery can precede the first layout callback.
    },
    markNavigation() { navigation = now(); },
    navigationLayout() {
      if (navigation === null) return;
      const ms = elapsed(navigation); navigation = null;
      if (ms !== null) report("navigation_layout", ms, "ok");
    },
  };
}

/** Progress labels and speaker markers are not a useful result. Interactive waiting cards count. */
export function isUsefulCard(card: { kind?: unknown; phase?: unknown } | null | undefined) {
  return !!card && !["step", "speaker", "consult", "handoff"].includes(String(card.kind)) && ["done", "waiting"].includes(String(card.phase));
}
