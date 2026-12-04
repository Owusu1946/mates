import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatSettings, summarySettings } from "./model-settings.js";
import { isTrivialChatMessage } from "./agent-prompt.js";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("task model settings", () => {
  it("only sends settings supported by the captured model catalog", () => {
    const catalog = JSON.parse(readFileSync(new URL("../evals/model-capabilities-2026-12-04.json", import.meta.url), "utf8"));
    for (const model of catalog.models) {
      const greeting = chatSettings(model.id, true);
      const summary = summarySettings(model.id);
      for (const settings of [greeting, summary]) {
        for (const key of Object.keys(settings)) expect(model.supported_parameters).toContain(key);
        expect(model.reasoning.supported_efforts).toContain(settings.reasoning!.effort);
      }
      expect(model.reasoning.mandatory).toBe(false);
      expect(summary.max_tokens).toBeLessThanOrEqual(model.max_completion_tokens);
    }
  });

  it("keeps reasoning defaults for actionable follow-ups and questions", () => {
    for (const [text, previous] of [["ok", "Should I send it?"], ["thanks", "Should I send it?"], ["How should I plan my budget?", ""]]) {
      expect(chatSettings("openai/gpt-5.6-luna", isTrivialChatMessage(text, previous))).toEqual({});
    }
    expect(chatSettings("openai/gpt-5.6-luna", isTrivialChatMessage("Hi"))).toMatchObject({ reasoning: { effort: "none" } });
  });

  it("does not assume unknown models or variants support the presets", () => {
    for (const model of ["vendor/custom", "anthropic/claude-sonnet-5.5", "openai/gpt-5.6-luna:custom"]) {
      expect(chatSettings(model, true)).toEqual({});
      expect(summarySettings(model)).toEqual({});
    }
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
