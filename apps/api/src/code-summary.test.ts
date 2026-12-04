import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const meter = vi.hoisted(() => vi.fn());
vi.mock("./usage/openrouter.js", () => ({ meterOpenRouter: meter }));
const context = { userId: "test", source: "code" as const };

beforeEach(() => {
  vi.resetModules();
  meter.mockReset();
  vi.stubEnv("OPENROUTER_SUMMARY_MODEL", "openai/gpt-5.6-luna");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("code summary request", () => {
  it("uses the summary model and budget without altering its evidence", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ choices: [{ message: { content: "- Fixed sign-in" }, finish_reason: "stop" }], usage: { cost: 0.001 } }));
    vi.stubGlobal("fetch", fetcher);
    const { summarise } = await import("./code-summary.js");
    expect(await summarise("Fix sign-in", "auth.ts +1", "Fixed the redirect", context)).toBe("- Fixed sign-in");
    const request = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(request).toMatchObject({ model: "openai/gpt-5.6-luna", max_tokens: 1200, reasoning: { effort: "low" }, verbosity: "low", usage: { include: true } });
    expect(request.messages[1].content).toContain("Fixed the redirect");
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

  it("keeps the existing fallback when inference fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const { summarise } = await import("./code-summary.js");
    expect(await summarise("Fix sign-in", "stat", "notes", context)).toBe("- Fix sign-in");
  });
});
