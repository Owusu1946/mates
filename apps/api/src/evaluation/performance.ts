import { performanceSchema, type PerformanceEvent } from "../performance.js";
import { reportMeasurements } from "./measurements.js";

export function distribution(values: (number | null)[]) {
  const sorted = values.filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  const p = (fraction: number) => sorted.length ? sorted[Math.ceil(fraction * sorted.length) - 1]! : null;
  return { samples: values.length, known: sorted.length, unknown: values.length - sorted.length, p50: p(0.5), p95: p(0.95) };
}

/** Offline, strict whitelist; reports no raw identities, request contents or errors. Stages overlap and are not additive. */
export function reportPerformance(jsonl: string) {
  const seen = new Map<string, PerformanceEvent>(); const conflicts = new Set<string>();
  let malformed = 0, invalid = 0, ignored = 0, duplicates = 0;
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let value: unknown; try { value = JSON.parse(line); } catch { malformed++; continue; }
    if (!value || typeof value !== "object" || !("event" in value) || value.event !== "app_performance") { ignored++; continue; }
    const parsed = performanceSchema.safeParse(value);
    if (!parsed.success) { invalid++; continue; }
    const event = parsed.data, previous = seen.get(event.sampleId);
    if (conflicts.has(event.sampleId)) { duplicates++; continue; }
    if (previous) { duplicates++; if (JSON.stringify(previous) !== JSON.stringify(event)) { seen.delete(event.sampleId); conflicts.add(event.sampleId); } continue; }
    seen.set(event.sampleId, event);
  }
  const groups = new Map<string, PerformanceEvent[]>();
  for (const event of seen.values()) {
    const key = [event.cohort, event.layer, event.stage, event.flow, event.outcome].join("/");
    const group = groups.get(key);
    if (group) group.push(event); else groups.set(key, [event]);
  }
  return {
    version: 1, mode: "offline-observed-samples", events: seen.size, malformed, invalid, ignored, duplicates, conflictingSamples: conflicts.size,
    stages: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([group, events]) => ({ group, durationMs: distribution(events.map(e => e.durationMs)), outcomes: Object.fromEntries(["ok", "error", "cancelled", "waiting", "unknown"].map(outcome => [outcome, events.filter(e => e.outcome === outcome).length])) })),
    modelUsage: reportMeasurements(jsonl),
    notes: ["Milestones, provider spans, model spans and client spans overlap. Do not add them.", "Local stubs and development traces do not establish production latency, quality or cost.", "Unknown timings and unreported cost/cache fields remain unknown."],
  };
}
