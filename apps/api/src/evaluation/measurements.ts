import { z } from "zod";

const count = z.number().int().nonnegative().nullable();
const measurementSchema = z.object({
  event: z.literal("openrouter_measurement"), version: z.literal(1),
  attemptId: z.string().uuid(), source: z.string().min(1), requestedModel: z.string().min(1),
  resolvedModel: z.string().nullable(), upstreamProvider: z.string().nullable(),
  outcome: z.enum(["completed", "interrupted"]), usageReported: z.boolean(),
  inputTokens: count, outputTokens: count, cacheReadTokens: count, cacheWriteTokens: count, reasoningTokens: count,
  // Earlier exports may omit this component; absence is not a measured zero.
  routerCostUsd: z.number().nonnegative().finite().nullable().optional().default(null),
  totalCostUsd: z.number().nonnegative().finite().nullable(), durationMs: count, firstTokenMs: count,
});
type Measurement = z.infer<typeof measurementSchema>;
const fields = ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "reasoningTokens", "routerCostUsd", "totalCostUsd"] as const;

function latency(values: (number | null)[]) {
  const known = values.filter((value): value is number => value !== null).sort((a, b) => a - b);
  const percentile = (p: number) => known.length ? known[Math.ceil(p * known.length) - 1]! : null;
  return { count: known.length, p50: percentile(0.5), p95: percentile(0.95) };
}

function summarize(events: Measurement[]) {
  const totals = Object.fromEntries(fields.map((field) => {
    const known = events.flatMap((event) => event[field] === null ? [] : [event[field]!]);
    return [field, { known: known.length, sum: known.length ? known.reduce((a, b) => a + b, 0) : null }];
  }));
  const pairs = events.filter((event) => event.inputTokens !== null && event.cacheReadTokens !== null && event.cacheReadTokens <= event.inputTokens);
  const invalidPairs = events.filter((event) => event.inputTokens !== null && event.cacheReadTokens !== null && event.cacheReadTokens > event.inputTokens).length;
  const inputs = pairs.reduce((sum, event) => sum + event.inputTokens!, 0);
  const reads = pairs.reduce((sum, event) => sum + event.cacheReadTokens!, 0);
  const hits = pairs.filter((event) => event.cacheReadTokens! > 0).length;
  return {
    events: events.length,
    completed: events.filter((event) => event.outcome === "completed").length,
    interrupted: events.filter((event) => event.outcome === "interrupted").length,
    usageReported: events.filter((event) => event.usageReported).length,
    totals,
    cacheReads: { pairedEvents: pairs.length, invalidPairs, inputTokens: pairs.length ? inputs : null, readTokens: pairs.length ? reads : null, fraction: inputs ? reads / inputs : null, hitEvents: hits, hitEventFraction: pairs.length ? hits / pairs.length : null },
    durationMs: latency(events.map((event) => event.durationMs)),
    firstTokenMs: latency(events.map((event) => event.firstTokenMs)),
  };
}

/** Aggregate exported JSON lines only. No inference, database access, pricing assumptions, or raw prompt output. */
export function reportMeasurements(jsonl: string) {
  const events = new Map<string, Measurement>();
  const conflicts = new Set<string>();
  let lines = 0, malformedLines = 0, invalidEvents = 0, ignoredLines = 0, duplicateEvents = 0, validLines = 0;
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    lines++;
    let body: unknown;
    try { body = JSON.parse(line); } catch { malformedLines++; continue; }
    if (!body || typeof body !== "object" || !("event" in body) || body.event !== "openrouter_measurement") { ignoredLines++; continue; }
    const parsed = measurementSchema.safeParse(body);
    if (!parsed.success) { invalidEvents++; continue; }
    validLines++;
    const event = parsed.data;
    if (conflicts.has(event.attemptId)) { duplicateEvents++; continue; }
    const previous = events.get(event.attemptId);
    if (previous) {
      duplicateEvents++;
      if (JSON.stringify(previous) !== JSON.stringify(event)) {
        conflicts.add(event.attemptId);
        events.delete(event.attemptId); // Neither version is reliable enough to include.
      }
    } else events.set(event.attemptId, event);
  }
  const groups = new Map<string, Measurement[]>();
  for (const event of events.values()) {
    const key = JSON.stringify([event.source, event.requestedModel, event.resolvedModel, event.upstreamProvider]);
    const group = groups.get(key) ?? [];
    group.push(event);
    groups.set(key, group);
  }
  return {
    version: 1, mode: "offline-log-report", quality: "unmeasured",
    integrity: { lines, validLines, malformedLines, invalidEvents, ignoredLines, duplicateEvents, conflictingAttempts: conflicts.size },
    overall: summarize([...events.values()]),
    groups: [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, group]) => ({
      source: group[0]!.source, requestedModel: group[0]!.requestedModel, resolvedModel: group[0]!.resolvedModel, upstreamProvider: group[0]!.upstreamProvider,
      ...summarize(group),
    })),
  };
}
