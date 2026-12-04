import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { cacheRouting, conversationCache, providerCaching } from "./prompt-cache.js";

describe("cache routing", () => {
  it("preserves existing user and conversation keys and separates users", () => {
    const expected = {
      prompt_cache_key: createHash("sha256").update("user").digest("hex"),
      session_id: createHash("sha256").update("user\0chat").digest("hex"),
    };
    expect(cacheRouting("user", "chat")).toEqual(expected);
    expect(cacheRouting("user", "chat")).toEqual(cacheRouting("user", "chat"));
    expect(cacheRouting("other", "chat").prompt_cache_key).not.toBe(expected.prompt_cache_key);
    expect(cacheRouting("user", "other").session_id).not.toBe(expected.session_id);
    expect(cacheRouting("user", "other").prompt_cache_key).toBe(expected.prompt_cache_key);
    expect(cacheRouting(undefined, "chat")).toEqual({});
    expect(JSON.stringify(expected)).not.toContain("user");
  });
});

describe("provider-managed caching", () => {
  it("leaves automatic providers, variants and unknown IDs free of extra cache controls", () => {
    const messages = [{ role: "system", content: "Stable" }, { role: "user", content: "Question" }];
    for (const model of ["openai/gpt-5.6-luna", "openai/gpt-5.6-sol", "openai/gpt-6-luna", "openai/gpt-5", "google/gemini-2.5-pro", "deepseek/deepseek-chat", "x-ai/grok-4", "moonshotai/kimi-k3", "vendor/custom", "anthropic/claude-sonnet-5.5:custom"]) {
      expect(providerCaching(model)).toEqual({});
      const request = conversationCache(model, messages, "user", "chat");
      expect(request).toEqual({ ...cacheRouting("user", "chat"), messages });
      expect(request.messages).toBe(messages);
      expect(JSON.stringify(request)).not.toMatch(/prompt_cache_breakpoint|prompt_cache_options|cache_control/);
    }
  });

  it("enables the advancing automatic boundary only for verified Claude IDs", () => {
    for (const model of ["anthropic/claude-sonnet-5.5", "anthropic/claude-opus-5.5"]) {
      expect(providerCaching(model)).toEqual({ cache_control: { type: "ephemeral" } });
      const messages = [{ role: "system", content: "Stable" }];
      const request = conversationCache(model, messages, "user", "chat");
      expect(request).toEqual({ ...cacheRouting("user", "chat"), cache_control: { type: "ephemeral" }, messages });
      expect(request.messages).toBe(messages);
      expect(request.cache_control).not.toHaveProperty("ttl");
    }
  });

  it("preserves existing provider markers, attachments and tool metadata without mutation", () => {
    const messages = [
      { role: "system", content: [{ type: "text", text: "Provider prefix", cache_control: { type: "ephemeral" } }] },
      { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,test" } }] },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "lookup", arguments: "{}" } }] },
      { role: "tool", content: "records", tool_call_id: "c1" },
    ];
    const before = JSON.stringify(messages);
    const request = conversationCache("qwen/qwen3-max", messages, "user", "chat");
    expect(request.messages).toBe(messages);
    expect(JSON.stringify(messages)).toBe(before);
    expect(request.messages[3]).toHaveProperty("tool_call_id", "c1");
  });
});
