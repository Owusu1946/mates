import { describe, expect, it } from "vitest";
import { visitorAllowed } from "./page-apps-share.js";

describe("pacing a shared page's visitors", () => {
  it("lets each visitor do so much in a window, then again once it passes", () => {
    const key = `test:${Math.random()}`;
    const at = 1_000_000;
    expect([1, 2, 3].map((n) => visitorAllowed(key, 3, 60_000, at + n))).toEqual([true, true, true]);
    expect(visitorAllowed(key, 3, 60_000, at + 10)).toBe(false);
    expect(visitorAllowed(`${key}:other`, 3, 60_000, at + 10)).toBe(true);
    expect(visitorAllowed(key, 3, 60_000, at + 60_010)).toBe(true);
  });
});
