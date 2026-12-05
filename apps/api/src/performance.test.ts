import { afterEach, describe, expect, it, vi } from "vitest";
import { durationMs, measureOperation, performanceEvent, startMeasurement, toolFlow } from "./performance.js";
afterEach(() => vi.restoreAllMocks());
describe("performance measurements", () => {
  it("keeps clock errors unknown instead of pretending zero", () => {
    expect(durationMs(5, 4)).toBeNull(); expect(durationMs(0, Infinity)).toBeNull(); expect(durationMs(5, 5)).toBe(0);
  });
  it("emits exactly once and excludes request/error/identity fields", () => {
    const emit = vi.fn(); let time = 10;
    const context = { stage: "provider_call" as const, flow: "email" as const, ref: "private-run", enabled: true, prompt: "private", email: "secret@example.test" };
    const finish = startMeasurement(context, { now: () => time, emit }); time = 27.25; finish("error"); finish("ok");
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]![0]).toMatchObject({ durationMs: 17.25, outcome: "error" });
    expect(JSON.stringify(emit.mock.calls)).not.toMatch(/private|secret@example/);
  });
  it("does not change execution when logging throws or instrumentation is disabled", async () => {
    vi.spyOn(console, "info").mockImplementation(() => { throw new Error("sink failed"); });
    await expect(measureOperation({ stage: "provider_call", flow: "other", enabled: true }, async () => 42)).resolves.toBe(42);
    const now = vi.fn(); startMeasurement({ stage: "provider_call", flow: "other", enabled: false }, { now })(); expect(now).not.toHaveBeenCalled();
  });
  it("keeps the same failure object and classifies returned provider failures", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const error = new Error("private body");
    await expect(measureOperation({ stage: "provider_call", flow: "other", enabled: true }, async () => { throw error; })).rejects.toBe(error);
    expect(JSON.parse(String(log.mock.calls[0]![0])).outcome).toBe("error");
    await measureOperation({ stage: "provider_call", flow: "email", enabled: true }, async () => ({ successful: false }), value => value.successful ? "ok" : "error");
    expect(JSON.parse(String(log.mock.calls[1]![0])).outcome).toBe("error");
    expect(JSON.stringify(log.mock.calls)).not.toContain("private body");
  });
  it("rejects arbitrary dimensions and does not label mixed batches as one app", () => {
    expect(() => performanceEvent({ stage: "private-query" as never, flow: "chat" }, 1, "ok")).toThrow();
    expect(toolFlow("COMPOSIO_MULTI_EXECUTE_TOOL", [{ tool_slug: "GMAIL_FETCH_EMAILS" }, { tool_slug: "GOOGLECALENDAR_EVENTS_LIST" }])).toBe("other");
    expect(toolFlow("COMPOSIO_MULTI_EXECUTE_TOOL", [{ tool_slug: "GMAIL_FETCH_EMAILS" }])).toBe("email");
  });
});
