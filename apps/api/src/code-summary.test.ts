import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const meter = vi.hoisted(() => vi.fn());
vi.mock("./usage/openrouter.js", () => ({ meterOpenRouter: meter }));
const context = { userId: "test", source: "code" as const };

beforeEach(() => {
  vi.resetModules();
  meter.mockReset();
  vi.stubEnv("OPENROUTER_TASK_SETTINGS", undefined);
  vi.stubEnv("OPENROUTER_SUMMARY_MODEL", "openai/gpt-5.6-luna");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("code summary request", () => {
  it("uses the summary model and provider defaults without altering its evidence", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ choices: [{ message: { content: "- Fixed sign-in" }, finish_reason: "stop" }], usage: { cost: 0.001 } }));
    vi.stubGlobal("fetch", fetcher);
    const { summarise } = await import("./code-summary.js");
    expect(await summarise("Fix sign-in", "auth.ts +1", "Fixed the redirect", context)).toBe("- Fixed sign-in");
    const request = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(request).toMatchObject({ model: "openai/gpt-5.6-luna", usage: { include: true } });
    expect(request.messages[1].content).toContain("Fixed the redirect");
    expect(request.max_tokens).toBeUndefined();
    expect(request.reasoning).toBeUndefined();
    expect(request.verbosity).toBeUndefined();
    expect(request.prompt_cache_options).toBeUndefined();
    expect(JSON.stringify(request)).not.toContain("prompt_cache_breakpoint");
    expect(meter).toHaveBeenCalledWith(context, request.model, { cost: 0.001 }, expect.objectContaining({ startedAt: expect.any(Number) }));
  });

  it("rejects a truncated summary while retaining its reported cost", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ choices: [{ finish_reason: "length", message: { content: "- Partially written" } }], usage: { cost: 0.002 } })));
    const { summarise } = await import("./code-summary.js");
    expect(await summarise("Fix sign-in", "stat", "notes", context)).toBe("- Fix sign-in");
    expect(meter).toHaveBeenCalledWith(context, expect.any(String), { cost: 0.002 }, expect.any(Object));
  });

  it("omits unverified settings for a custom summary model", async () => {
    vi.stubEnv("OPENROUTER_SUMMARY_MODEL", "vendor/custom");
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ choices: [{ message: { content: "- Summary" } }] }));
    vi.stubGlobal("fetch", fetcher);
    const { summarise } = await import("./code-summary.js");
    await summarise("Task", "stat", "notes", context);
    const request = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(request.model).toBe("vendor/custom");
    expect(request.reasoning).toBeUndefined();
    expect(request.verbosity).toBeUndefined();
    expect(request.max_tokens).toBeUndefined();
    expect(request.prompt_cache_options).toBeUndefined();
  });

  it("allows provider-managed reuse for Claude summaries without a task-specific disable policy", async () => {
    vi.stubEnv("OPENROUTER_SUMMARY_MODEL", "anthropic/claude-opus-5.5");
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ choices: [{ message: { content: "- Summary" } }] }));
    vi.stubGlobal("fetch", fetcher);
    const { summarise } = await import("./code-summary.js");
    await summarise("Task", "stat", "notes", context);
    const request = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(request.cache_control).toEqual({ type: "ephemeral" });
    expect(request.prompt_cache_options).toBeUndefined();
    expect(request.reasoning).toBeUndefined();
    expect(request.verbosity).toBeUndefined();
  });

  it("forwards validated custom summary settings without changing cache policy", async () => {
    vi.stubEnv("OPENROUTER_SUMMARY_MODEL", "vendor/custom");
    vi.stubEnv("OPENROUTER_TASK_SETTINGS", JSON.stringify({ summary: { "vendor/custom": { max_tokens: 1600, reasoning_effort: "low" } } }));
    const fetcher = vi.fn(async (url: string, _init?: RequestInit) => url.endsWith("/models")
      ? Response.json({ data: [{ id: "vendor/custom", supported_parameters: ["max_tokens", "reasoning"], reasoning: { supported_efforts: ["low"] }, top_provider: { max_completion_tokens: 4000 } }] })
      : Response.json({ choices: [{ message: { content: "- Custom summary" } }] }));
    vi.stubGlobal("fetch", fetcher);
    const { summarise } = await import("./code-summary.js");
    expect(await summarise("Task", "stat", "notes", context)).toBe("- Custom summary");
    const request = JSON.parse(fetcher.mock.calls[1][1]!.body as string);
    expect(request).toMatchObject({ model: "vendor/custom", max_tokens: 1600, reasoning: { effort: "low" }, provider: { require_parameters: true } });
    expect(request.prompt_cache_options).toBeUndefined();
  });

  it("surfaces provider rejection of configured settings instead of silently using fallback text", async () => {
    vi.stubEnv("OPENROUTER_TASK_SETTINGS", JSON.stringify({ summary: { "openai/gpt-5.6-luna": { max_tokens: 1600 } } }));
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/models")
      ? Response.json({ data: [{ id: "openai/gpt-5.6-luna", supported_parameters: ["max_tokens"] }] })
      : new Response("Unsupported settings", { status: 400 })));
    const { summarise } = await import("./code-summary.js");
    await expect(summarise("Task", "stat", "notes", context)).rejects.toThrow(/rejected configured settings.*HTTP 400/);
  });

  it("does not hide invalid configured settings behind a task-text fallback", async () => {
    vi.stubEnv("OPENROUTER_TASK_SETTINGS", "broken");
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const { summarise } = await import("./code-summary.js");
    await expect(summarise("Task", "stat", "notes", context)).rejects.toThrow(/OPENROUTER_TASK_SETTINGS/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps the existing fallback when inference fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const { summarise } = await import("./code-summary.js");
    expect(await summarise("Fix sign-in", "stat", "notes", context)).toBe("- Fix sign-in");
  });
});
