import { describe, expect, it } from "vitest";
import { reportMeasurements } from "./measurements.js";

let serial = 0;
const event = (changes: Record<string, unknown> = {}) => ({
  event: "openrouter_measurement", version: 1, attemptId: `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`,
  source: "chat", requestedModel: "test/model", resolvedModel: null, upstreamProvider: null,
  outcome: "completed", usageReported: true,
  inputTokens: null, outputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, reasoningTokens: null,
  totalCostUsd: null, durationMs: null, firstTokenMs: null,
  ...changes,
});
const lines = (...events: unknown[]) => events.map((item) => JSON.stringify(item)).join("\n");

describe("offline measurement reports", () => {
  it("keeps an empty report unmeasured instead of inventing zeros", () => {
    const report = reportMeasurements("");
    expect(report.overall.events).toBe(0);
    expect(report.overall.totals.totalCostUsd).toEqual({ known: 0, sum: null });
    expect(report.overall.cacheReads.fraction).toBeNull();
    expect(report.overall.durationMs).toEqual({ count: 0, p50: null, p95: null });
    expect(report.quality).toBe("unmeasured");
  });

  it("reports account charges separately from an unknown inclusive total", () => {
    const report = reportMeasurements(lines(event({ routerCostUsd: 0.002 }), event({ routerCostUsd: 0 }), event()));
    expect(report.overall.totals.routerCostUsd).toEqual({ known: 2, sum: 0.002 });
    expect(report.overall.totals.totalCostUsd).toEqual({ known: 0, sum: null });
    expect(report.integrity.invalidEvents).toBe(0);
  });

  it("counts measured zeros separately from missing fields", () => {
    const report = reportMeasurements(lines(event({ totalCostUsd: 0, cacheWriteTokens: 0, cacheReadTokens: 0, inputTokens: 0, durationMs: 0 }), event({ usageReported: false })));
    expect(report.overall.totals.totalCostUsd).toEqual({ known: 1, sum: 0 });
    expect(report.overall.totals.cacheWriteTokens).toEqual({ known: 1, sum: 0 });
    expect(report.overall.cacheReads).toMatchObject({ pairedEvents: 1, fraction: null, hitEventFraction: 0 });
    expect(report.overall.usageReported).toBe(1);
  });

  it("uses matching known input/read pairs for token-weighted cache fractions", () => {
    const report = reportMeasurements(lines(
      event({ inputTokens: 100, cacheReadTokens: 80, cacheWriteTokens: 20 }),
      event({ inputTokens: 900, cacheReadTokens: 0 }),
      event({ inputTokens: 10000 }), event({ cacheReadTokens: 100 }),
    ));
    expect(report.overall.cacheReads).toEqual({ pairedEvents: 2, invalidPairs: 0, inputTokens: 1000, readTokens: 80, fraction: 0.08, hitEvents: 1, hitEventFraction: 0.5 });
    expect(report.overall.totals.cacheWriteTokens).toEqual({ known: 1, sum: 20 });
  });

  it("includes interrupted attempts in reported costs and latency samples", () => {
    const report = reportMeasurements(lines(event({ outcome: "interrupted", totalCostUsd: 0.02, durationMs: 100 }), event({ totalCostUsd: 0.01, durationMs: 300, firstTokenMs: 20 })));
    expect(report.overall).toMatchObject({ completed: 1, interrupted: 1, durationMs: { count: 2, p50: 100, p95: 300 }, firstTokenMs: { count: 1, p50: 20, p95: 20 } });
    expect(report.overall.totals.totalCostUsd.sum).toBeCloseTo(0.03);
    expect(report).not.toHaveProperty("taskSuccessRate");
  });

  it("deduplicates repeated delivery without counting a charge twice", () => {
    const item = event({ totalCostUsd: 0.01 });
    const report = reportMeasurements(lines(item, item));
    expect(report.overall.events).toBe(1);
    expect(report.overall.totals.totalCostUsd.sum).toBe(0.01);
    expect(report.integrity.duplicateEvents).toBe(1);
  });

  it("excludes conflicting deliveries instead of selecting an arbitrary value", () => {
    const item = event({ totalCostUsd: 0.01 });
    const report = reportMeasurements(lines(item, { ...item, totalCostUsd: 0.5 }, item));
    expect(report.overall.events).toBe(0);
    expect(report.overall.totals.totalCostUsd.sum).toBeNull();
    expect(report.integrity).toMatchObject({ duplicateEvents: 2, conflictingAttempts: 1 });
  });

  it("separates provider/model routes and does not echo unrelated fields", () => {
    const report = reportMeasurements(lines(event({ upstreamProvider: "A", prompt: "PRIVATE PROMPT", userHash: "PRIVATE USER" }), event({ upstreamProvider: "B" })));
    expect(report.groups).toHaveLength(2);
    expect(JSON.stringify(report)).not.toMatch(/PRIVATE/);
  });

  it("reports malformed, invalid, and unrelated records separately", () => {
    const report = reportMeasurements(lines({ event: "other" }, event({ inputTokens: -1 }), event()) + "\nnot json");
    expect(report.integrity).toMatchObject({ lines: 4, validLines: 1, malformedLines: 1, invalidEvents: 1, ignoredLines: 1 });
    expect(report.overall.events).toBe(1);
  });

  it("flags impossible cache pairs without discarding their reported cost", () => {
    const report = reportMeasurements(lines(event({ inputTokens: 10, cacheReadTokens: 20, totalCostUsd: 0.01 })));
    expect(report.overall.cacheReads).toMatchObject({ pairedEvents: 0, invalidPairs: 1, fraction: null });
    expect(report.overall.totals.totalCostUsd.sum).toBe(0.01);
  });
});
