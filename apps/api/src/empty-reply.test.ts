import { describe, expect, it } from "vitest";
import { emptyReplyFallback } from "./empty-reply.js";

describe("a reply after tools is never blank", () => {
  it("says it's done when this turn's tools worked", () => {
    expect(emptyReplyFallback([
      { role: "user", content: "Remind me in 1 minute to stretch" },
      { role: "assistant", content: null },
      { role: "tool", content: JSON.stringify({ reminder: { id: "r1", at: "2026-12-06T10:00:00Z" } }) },
    ])).toBe("Done.");
  });

  it("is honest when a tool in this turn failed", () => {
    expect(emptyReplyFallback([
      { role: "user", content: "Check my email" },
      { role: "tool", content: JSON.stringify({ error: "Gmail isn't connected" }) },
    ])).toMatch(/went wrong/);
    expect(emptyReplyFallback([
      { role: "user", content: "Send it" },
      { role: "tool", content: JSON.stringify({ successful: false }) },
    ])).toMatch(/went wrong/);
  });

  it("only looks at this turn, not an earlier failure", () => {
    expect(emptyReplyFallback([
      { role: "user", content: "earlier" },
      { role: "tool", content: JSON.stringify({ error: "old" }) },
      { role: "user", content: "now" },
      { role: "tool", content: JSON.stringify({ ok: true }) },
    ])).toBe("Done.");
  });
});
