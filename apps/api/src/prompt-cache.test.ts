import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { cacheRouting } from "./prompt-cache.js";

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
