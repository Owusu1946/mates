import { describe, expect, it } from "vitest";
import { performanceEvent } from "../performance.js";
import { distribution, reportPerformance } from "./performance.js";
describe("offline stage reports", () => {
  it("reports p50/p95 and unknown coverage without inventing timings", () => {
    expect(distribution([null, 10, 20, 30, 100])).toEqual({ samples: 5, known: 4, unknown: 1, p50: 20, p95: 100 });
    expect(distribution([null]).p50).toBeNull();
  });
  it("separates cohorts/failures, deduplicates exports and strips identifiers", () => {
    const event = performanceEvent({ stage: "provider_call", flow: "email", ref: "private-run", cohort: "local_stub" }, 20, "error");
    const dev = performanceEvent({ stage: "provider_call", flow: "email", cohort: "development" }, 100, "ok");
    const report = reportPerformance([event, event, dev].map(e => JSON.stringify(e)).join("\n"));
    expect(report.events).toBe(2); expect(report.duplicates).toBe(1); expect(report.stages).toHaveLength(2);
    expect(JSON.stringify(report)).not.toContain(event.refHash!);
    expect(report.stages.some(s => s.outcomes.error === 1)).toBe(true);
  });
  it("excludes conflicting or non-whitelisted records", () => {
    const event = performanceEvent({ stage: "provider_call", flow: "email" }, 1, "ok");
    const report = reportPerformance([JSON.stringify(event), JSON.stringify({ ...event, durationMs: 2 }), JSON.stringify({ ...event, sampleId: "other", prompt: "secret" }), "bad"].join("\n"));
    expect(report.events).toBe(0); expect(report.conflictingSamples).toBe(1); expect(report.invalid).toBe(1); expect(report.malformed).toBe(1);
    expect(JSON.stringify(report)).not.toContain("secret");
  });
});
