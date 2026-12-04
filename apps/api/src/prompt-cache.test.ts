import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildPromptMessages, sortToolsByName } from "./agent-prompt.js";
import { cacheRouting, conversationCache, oneShotCache } from "./prompt-cache.js";

const model = "openai/gpt-5.6-luna";
const marker = { mode: "explicit" };

describe("cache routing", () => {
  it("preserves existing user and conversation keys across calls and separates users", () => {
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

describe("conversation cache boundaries", () => {
  it("keeps marked stable content identical as the clock and retrieved context change", () => {
    const build = (context: string) => conversationCache(model, buildPromptMessages({
      stableInstructions: "App instructions", stableUserContext: "You are Esi",
      turns: [{ role: "user", content: "Check my email" }], volatileContext: [context],
    }), "user", "chat");
    const first = build("Memory A. Current time 09:00");
    const second = build("Memory B. Current time 09:01");
    expect(first.messages.slice(0, 2)).toEqual(second.messages.slice(0, 2));
    expect(first.messages.slice(2)).not.toEqual(second.messages.slice(2));
    expect(first.messages[0].content).toEqual([{ type: "text", text: "App instructions", prompt_cache_breakpoint: marker }]);
    expect(first.messages[1].content).toBe("You are Esi");
    expect(first).not.toHaveProperty("prompt_cache_options");
  });

  it("does not mutate history, attachment blocks, or tool call/result metadata", () => {
    const messages = [
      { role: "system", content: "Stable" },
      { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,test" } }] },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "lookup", arguments: "{}" } }] },
      { role: "tool", content: "records", tool_call_id: "c1" },
    ];
    const before = JSON.stringify(messages);
    const request = conversationCache(model, messages, "user", "chat");
    expect(JSON.stringify(messages)).toBe(before);
    expect(request.messages.slice(1)).toEqual(messages.slice(1));
    expect(request.messages[1]).toBe(messages[1]);
    expect(request.messages[3]).toHaveProperty("tool_call_id", "c1");
  });

  it("never marks later system context, including consecutive memory messages", () => {
    const messages = [{ role: "system", content: "Stable" }, { role: "user", content: "Question" }, { role: "system", content: "Volatile" }];
    expect(conversationCache(model, messages, "user", "chat").messages[2]).toBe(messages[2]);
    const consecutive = [{ role: "system", content: "Stable" }, { role: "system", content: "Memory" }];
    expect(conversationCache(model, consecutive).messages[1]).toBe(consecutive[1]);
  });

  it("leaves preformatted content blocks intact instead of dropping metadata", () => {
    const messages = [{ role: "system", content: [{ type: "text", text: "Existing", cache_control: { type: "ephemeral" } }] }];
    expect(conversationCache(model, messages).messages[0]).toBe(messages[0]);
  });

  it("keeps unknown models and older generations free of new cache fields", () => {
    const messages = [{ role: "system", content: "Stable" }];
    for (const id of ["vendor/custom", "openai/gpt-5", "openai/gpt-5.6-luna:custom", "anthropic/claude-sonnet-5.5"]) {
      const request = conversationCache(id, messages, "user", "chat");
      expect(request.messages).toBe(messages);
      expect(request).not.toHaveProperty("prompt_cache_options");
      expect(oneShotCache(id)).toEqual({});
      expect(request.prompt_cache_key).toBe(cacheRouting("user").prompt_cache_key);
    }
  });

  it("preserves an existing conversation as later turns are appended", () => {
    const oldTurns = [{ role: "user", content: "Check my email" }, { role: "assistant", content: "Found two requests" }];
    const build = (turns: typeof oldTurns) => conversationCache(model, buildPromptMessages({ stableInstructions: "Stable", turns, volatileContext: ["Current context"] }), "user", "chat");
    const first = build(oldTurns);
    const next = build([...oldTurns, { role: "user", content: "Open the first" }]);
    expect(next.messages.slice(0, 3)).toEqual(first.messages.slice(0, 3));
    expect(next.session_id).toBe(first.session_id);
    const a = [{ function: { name: "b" } }, { function: { name: "a" } }];
    expect(sortToolsByName(a)).toEqual(sortToolsByName([...a].reverse()));
  });
});

describe("one-off cache writes", () => {
  it("uses explicit-only mode without breakpoints for verified summary models", () => {
    for (const id of [model, "openai/gpt-5.6-sol", "openai/gpt-6-luna"]) {
      expect(oneShotCache(id)).toEqual({ prompt_cache_options: { mode: "explicit" } });
    }
  });
});
