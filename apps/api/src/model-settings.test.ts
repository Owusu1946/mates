import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isTrivialChatMessage } from "./agent-prompt.js";

let settings: typeof import("./model-settings.js");
const model = "vendor/custom";
const capability = (extra = {}) => ({ id: model, supported_parameters: ["reasoning", "verbosity", "max_tokens"], reasoning: { mandatory: false, supported_efforts: ["none", "low", "high"] }, top_provider: { max_completion_tokens: 4000 }, ...extra });
const configure = (value: unknown) => vi.stubEnv("OPENROUTER_TASK_SETTINGS", JSON.stringify(value));
const metadata = (entry = capability()) => {
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ data: [entry] }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("OPENROUTER_TASK_SETTINGS", undefined);
  settings = await import("./model-settings.js");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("explicit task model settings", () => {
  it("keeps provider defaults without overrides and never fetches metadata", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    for (const id of [model, "openai/gpt-5.6-luna", "anthropic/claude-sonnet-5.5"]) {
      expect(await settings.chatSettings(id, true)).toEqual({});
      expect(await settings.summarySettings(id)).toEqual({});
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("supports custom IDs per task and requires parameter-compatible provider routing", async () => {
    configure({ summary: { [model]: { reasoning_effort: "low", verbosity: "low", max_tokens: 1600 } }, browser: { [model]: { max_tokens: 2000 } } });
    const fetcher = metadata();
    const [summary, browser] = await Promise.all([settings.summarySettings(model), settings.taskSettings("browser", model)]);
    expect(summary).toEqual({ reasoning: { effort: "low" }, verbosity: "low", max_tokens: 1600, provider: { require_parameters: true } });
    expect(browser).toEqual({ max_tokens: 2000, provider: { require_parameters: true } });
    expect(await settings.taskSettings("plain_chat", model)).toEqual({});
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/models");
  });

  it("applies greeting overrides only to genuine greetings and inherits ordinary chat settings", async () => {
    configure({ chat: { [model]: { max_tokens: 1800 } }, greeting: { [model]: { reasoning_effort: "none", verbosity: "low" } } });
    metadata();
    expect(await settings.chatSettings(model, isTrivialChatMessage("Hello"))).toMatchObject({ reasoning: { effort: "none" }, max_tokens: 1800 });
    for (const text of ["ok", "thanks"]) {
      expect(await settings.chatSettings(model, isTrivialChatMessage(text, "Should I send it?"))).toEqual({ max_tokens: 1800, provider: { require_parameters: true } });
    }
  });

  it.each([
    "not JSON", '{"unknown_task":{}}', '{"summary":{"vendor/custom":{"max_tokens":0}}}',
    '{"summary":{"vendor/custom":{"max_tokens":1.5}}}', '{"summary":{"vendor/custom":{"verbosity":"quiet"}}}',
    '{"summary":{"vendor/custom":{"cache_control":{}}}}',
  ])("rejects malformed configuration before metadata or inference: %s", async (raw) => {
    vi.stubEnv("OPENROUTER_TASK_SETTINGS", raw);
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    await expect(settings.summarySettings(model)).rejects.toThrow(/OPENROUTER_TASK_SETTINGS/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects unsupported parameters rather than dropping them", async () => {
    configure({ summary: { [model]: { verbosity: "low" } } });
    metadata(capability({ supported_parameters: ["max_tokens"] }));
    await expect(settings.summarySettings(model)).rejects.toThrow(/verbosity is not advertised/);
  });

  it("rejects disabling mandatory reasoning", async () => {
    configure({ summary: { [model]: { reasoning_effort: "none" } } });
    metadata(capability({ reasoning: { mandatory: true, supported_efforts: ["none", "low"] } }));
    await expect(settings.summarySettings(model)).rejects.toThrow(/reasoning is mandatory/);
  });

  it("rejects unsupported effort levels and output limits", async () => {
    configure({ summary: { [model]: { reasoning_effort: "medium" } } }); metadata();
    await expect(settings.summarySettings(model)).rejects.toThrow(/effort medium is not advertised/);
    configure({ summary: { [model]: { max_tokens: 4001 } } });
    await expect(settings.summarySettings(model)).rejects.toThrow(/advertised limit 4000/);
  });

  it("treats omitted effort metadata as unverified", async () => {
    configure({ summary: { [model]: { reasoning_effort: "low" } } });
    metadata(capability({ reasoning: {} }));
    await expect(settings.summarySettings(model)).rejects.toThrow(/effort low is not advertised/);
  });

  it("honors null effort lists as gateway-supported effort selection", async () => {
    configure({ summary: { [model]: { reasoning_effort: "minimal" } } });
    metadata(capability({ reasoning: { supported_efforts: null } }));
    expect(await settings.summarySettings(model)).toMatchObject({ reasoning: { effort: "minimal" } });
  });

  it("does not transfer settings to a different fallback, vision model or variant", async () => {
    configure({ chat: { [model]: { reasoning_effort: "none" } } });
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    expect(await settings.chatSettings("vendor/fallback", true)).toEqual({});
    expect(await settings.chatSettings(`${model}:nitro`, true)).toEqual({});
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects explicit overrides for unlisted models", async () => {
    configure({ summary: { [model]: { max_tokens: 900 } } });
    metadata(capability({ id: "other/model" }));
    await expect(settings.summarySettings(model)).rejects.toThrow(/model ID advertised by OpenRouter/);
  });

  it("fails clearly when metadata is unavailable", async () => {
    configure({ summary: { [model]: { max_tokens: 900 } } });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await expect(settings.summarySettings(model)).rejects.toThrow(/metadata is unavailable/);
  });
});

describe("independent task model selection", () => {
  it("lets plain chat and summaries follow the configured chat model", async () => {
    vi.stubEnv("OPENROUTER_CHAT_MODEL", "test/chat");
    vi.stubEnv("OPENROUTER_PLAIN_CHAT_MODEL", undefined);
    vi.stubEnv("OPENROUTER_SUMMARY_MODEL", undefined);
    vi.stubEnv("OPENROUTER_BROWSER_MODEL", undefined);
    const models = await import("./models.js");
    expect(models.PLAIN_CHAT_MODEL).toBe("test/chat");
    expect(models.SUMMARY_MODEL).toBe("test/chat");
    expect(models.BROWSER_MODEL).toBe("openai/gpt-5.6-luna");
  });

  it("treats blank task-model example variables as unset", async () => {
    vi.stubEnv("OPENROUTER_CHAT_MODEL", "test/chat");
    vi.stubEnv("OPENROUTER_PLAIN_CHAT_MODEL", "");
    vi.stubEnv("OPENROUTER_BROWSER_MODEL", "   ");
    vi.stubEnv("OPENROUTER_SUMMARY_MODEL", "");
    const models = await import("./models.js");
    expect(models.PLAIN_CHAT_MODEL).toBe("test/chat");
    expect(models.BROWSER_MODEL).toBe("openai/gpt-5.6-luna");
    expect(models.SUMMARY_MODEL).toBe("test/chat");
  });

  it("supports task overrides while preserving the stronger coding fallback", async () => {
    vi.resetModules();
    vi.stubEnv("OPENROUTER_PLAIN_CHAT_MODEL", "test/plain");
    vi.stubEnv("OPENROUTER_BROWSER_MODEL", "test/browser");
    vi.stubEnv("OPENROUTER_SUMMARY_MODEL", "test/summary");
    vi.stubEnv("OPENROUTER_FALLBACK_MODEL", "test/strong");
    vi.stubEnv("OPENROUTER_CODE_MODEL", undefined);
    const models = await import("./models.js");
    expect(models.PLAIN_CHAT_MODEL).toBe("test/plain");
    expect(models.BROWSER_MODEL).toBe("test/browser");
    expect(models.SUMMARY_MODEL).toBe("test/summary");
    expect(models.CODE_MODEL).toBe("test/strong");
  });
});
