import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { voiceNoteAllowed } from "./voice.js";
import { createHmac } from "node:crypto";

describe("voice note links", () => {
  beforeEach(() => { process.env.LINQ_WEBHOOK_SECRET = "whsec_test"; });
  afterEach(() => { delete process.env.LINQ_WEBHOOK_SECRET; });
  const sign = (user: string, id: string, expires: number) => createHmac("sha256", "voice:whsec_test").update(`${user}:${id}:${expires}`).digest("base64url");

  it("opens only with its own signature, for a day", () => {
    const now = Date.now(), expires = now + 60_000;
    expect(voiceNoteAllowed("user_1", "a", expires, sign("user_1", "a", expires), now)).toBe(true);
    expect(voiceNoteAllowed("user_2", "a", expires, sign("user_1", "a", expires), now)).toBe(false);
    expect(voiceNoteAllowed("user_1", "b", expires, sign("user_1", "a", expires), now)).toBe(false);
    expect(voiceNoteAllowed("user_1", "a", now - 1, sign("user_1", "a", now - 1), now)).toBe(false);
    expect(voiceNoteAllowed("user_1", "a", expires, "nope", now)).toBe(false);
  });
});
