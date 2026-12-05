import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./record.js", () => ({ recordUsage: vi.fn(async () => {}), usdToMicros: (usd: number) => Math.max(0, Math.round(usd * 1_000_000)) }));
import { meterOpenRouter, meterStream, readMeasurements, responseIdentity } from "./openrouter.js";
import { recordUsage } from "./record.js";
import { reportMeasurements } from "../evaluation/measurements.js";

afterEach(() => vi.restoreAllMocks());
const context = { userId: "private-user", source: "chat" as const, ref: "private-run" };
const encoder = new TextEncoder();

describe("model measurements", () => {
  it("emits a single JSON line that the offline reporter can consume", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await meterOpenRouter(context, "requested", { cost: 0, is_byok: false, prompt_tokens: 10, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 }, completion_tokens_details: { reasoning_tokens: 2 } }, { startedAt: performance.now() });
    const line = info.mock.calls[0][0] as string;
    expect(info.mock.calls[0]).toHaveLength(1);
    expect(line).not.toContain("\n");
    const report = reportMeasurements(line);
    expect(report.integrity).toMatchObject({ validLines: 1, invalidEvents: 0, malformedLines: 0 });
    expect(report.overall.events).toBe(1);
    expect(report.overall.totals.totalCostUsd).toEqual({ known: 1, sum: 0 });
    expect(report.overall.totals.reasoningTokens).toEqual({ known: 1, sum: 2 });
  });
  it("distinguishes absent, zero, and invalid token measurements", () => {
    expect(readMeasurements(undefined)).toMatchObject({ usageReported: false, inputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, totalCostUsd: null });
    expect(readMeasurements({ cost: 0, is_byok: false, prompt_tokens: 0, prompt_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 }, completion_tokens_details: { reasoning_tokens: 0 } })).toMatchObject({ usageReported: true, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, totalCostUsd: 0 });
    expect(readMeasurements({ prompt_tokens: -1, completion_tokens: NaN, prompt_tokens_details: { cached_tokens: 1.5, cache_write_tokens: null }, cost: Infinity })).toMatchObject({ inputTokens: null, outputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, totalCostUsd: null });
  });

  it("retains the account charge from the legacy streaming usage shape in reports", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const bytes = 'data: {"usage":{"cost":0.002,"prompt_tokens":10,"completion_tokens":2}}\n\ndata: [DONE]\n\n';
    const response = new Response(new ReadableStream({ start(c) { c.enqueue(encoder.encode(bytes)); c.close(); } }));
    expect(await meterStream(response, context, "requested").text()).toBe(bytes);
    const report = reportMeasurements(info.mock.calls[0][0] as string);
    expect(report.overall.totals.routerCostUsd).toEqual({ known: 1, sum: 0.002 });
    expect(report.overall.totals.totalCostUsd).toEqual({ known: 0, sum: null });
  });

  it("does not count an unknown billing scope as measured free usage", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await meterOpenRouter(context, "requested", { cost: 0, cost_details: { upstream_inference_cost: 0.02 } });
    const measurement = JSON.parse(info.mock.calls[0][0] as string);
    expect(measurement).toMatchObject({ byok: null, routerCostUsd: 0, upstreamCostUsd: 0.02, totalCostUsd: null });
    const report = reportMeasurements(info.mock.calls[0][0] as string);
    expect(report.overall.totals.totalCostUsd).toEqual({ known: 0, sum: null });
  });

  it("keeps BYOK partial costs unknown and does not infer cache writes", () => {
    expect(readMeasurements({ cost: 0.001, is_byok: true }).totalCostUsd).toBeNull();
    expect(readMeasurements({ cost: 0.001, is_byok: true, cost_details: { upstream_inference_cost: 0.02 } }).totalCostUsd).toBeCloseTo(0.021);
    expect(readMeasurements({ cost: 0.001, is_byok: false, cost_details: { upstream_inference_cost: 0.02 }, prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 50 } })).toMatchObject({ totalCostUsd: 0.001, cacheWriteTokens: null });
  });

  it("whitelists response metadata and logs missing usage without charging it", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.mocked(recordUsage).mockClear();
    expect(responseIdentity({ model: "openai/test", provider: "OpenAI", content: "private" })).toEqual({ resolvedModel: "openai/test", upstreamProvider: "OpenAI" });
    await meterOpenRouter(context, "requested", undefined, { startedAt: performance.now(), response: { model: "resolved", choices: [{ content: "SECRET" }] } });
    expect(recordUsage).not.toHaveBeenCalled();
    const measurement = JSON.parse(info.mock.calls[0][0] as string);
    expect(measurement).toMatchObject({ requestedModel: "requested", resolvedModel: "resolved", usageReported: false, cacheReadTokens: null, durationMs: expect.any(Number), firstTokenMs: null });
    expect(JSON.stringify(measurement)).not.toMatch(/private-user|private-run|SECRET/);
  });

  it("preserves split UTF-8 bytes and final usage without a newline", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const bytes = encoder.encode('data: {"model":"resolved","provider":"OpenAI","choices":[{"delta":{"content":"Hi 👋"}}]}\r\n\r\ndata: {"usage":{"cost":0,"prompt_tokens":100,"prompt_tokens_details":{"cached_tokens":0,"cache_write_tokens":50},"completion_tokens_details":{"reasoning_tokens":4}}}');
    const response = new Response(new ReadableStream({ start(c) { for (const byte of bytes) c.enqueue(new Uint8Array([byte])); c.close(); } }), { headers: { "content-type": "text/event-stream" } });
    const observed = meterStream(response, context, "requested", performance.now());
    expect(observed.headers.get("content-type")).toBe("text/event-stream");
    expect(new Uint8Array(await observed.arrayBuffer())).toEqual(bytes);
    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(info.mock.calls[0][0] as string)).toMatchObject({ outcome: "completed", resolvedModel: "resolved", upstreamProvider: "OpenAI", cacheReadTokens: 0, cacheWriteTokens: 50, reasoningTokens: 4, firstTokenMs: expect.any(Number) });
  });

  it("reports cancellation once and cancels the upstream reader", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ start(c) { c.enqueue(encoder.encode('data: {"choices":[{"delta":{"tool_calls":[{}]}}]}\n\n')); }, cancel }));
    const reader = meterStream(response, context, "requested", performance.now()).body!.getReader();
    await reader.read();
    await reader.cancel("stop");
    expect(cancel).toHaveBeenCalledWith("stop");
    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(info.mock.calls[0][0] as string)).toMatchObject({ outcome: "interrupted", usageReported: false, firstTokenMs: expect.any(Number) });
  });

  it("propagates stream failures and measures them as interrupted", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const response = new Response(new ReadableStream({ pull(c) { c.error(new Error("broken stream")); } }));
    await expect(meterStream(response, context, "requested").text()).rejects.toThrow("broken stream");
    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(info.mock.calls[0][0] as string)).toMatchObject({ outcome: "interrupted", usageReported: false, durationMs: null });
  });

  it("still records billing when the telemetry logger fails", async () => {
    vi.spyOn(console, "info").mockImplementation(() => { throw new Error("logger down"); });
    vi.mocked(recordUsage).mockClear();
    await meterOpenRouter(context, "requested", { cost: 0.002, prompt_tokens: 10 });
    expect(recordUsage).toHaveBeenCalledWith(expect.objectContaining({ costMicros: 2000, inputTokens: 10 }));
  });

  it("retains reported partial usage when the provider emits an SSE error", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.mocked(recordUsage).mockClear();
    const bytes = 'data: {"usage":{"cost":0.001}}\n\ndata: {"error":{"message":"failed"}}\n\ndata: [DONE]\n\n';
    const response = new Response(new ReadableStream({ start(c) { c.enqueue(encoder.encode(bytes)); c.close(); } }));
    expect(await meterStream(response, context, "requested").text()).toBe(bytes);
    expect(JSON.parse(info.mock.calls[0][0] as string)).toMatchObject({ outcome: "interrupted", usageReported: true, routerCostUsd: 0.001, totalCostUsd: null });
    expect(recordUsage).toHaveBeenCalledTimes(1);
  });
});
