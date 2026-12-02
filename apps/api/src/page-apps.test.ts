import { describe, expect, it } from "vitest";
import { docTokenValid, signedDocPath } from "./page-apps.js";
import { redactSecrets } from "./redact.js";

const page = "7f0c6d8e-1b2a-4c3d-9e8f-0a1b2c3d4e5f";
const day = 24 * 60 * 60_000;
const noon = Date.UTC(2026, 11, 2, 12);
const tokenOf = (path: string) => new URL(path, "https://api.test").searchParams.get("t")!;

describe("a live page's signed address", () => {
  it("opens its own version until the end of tomorrow, and is the same all day (so it caches)", () => {
    const path = signedDocPath(page, 3, "user_1", noon);
    expect(path).toMatch(new RegExp(`^/v1/pages/${page}/v/3/doc\\?t=`));
    expect(signedDocPath(page, 3, "user_1", noon + 6 * 60 * 60_000)).toBe(path);
    expect(docTokenValid(page, 3, tokenOf(path), noon + day)).toBe(true);
    expect(docTokenValid(page, 3, tokenOf(path), noon + 2 * day)).toBe(false);
  });

  it("opens nothing else, and nothing once changed", () => {
    const token = tokenOf(signedDocPath(page, 3, "user_1", noon));
    expect(docTokenValid(page, 4, token, noon)).toBe(false);
    expect(docTokenValid("another-page", 3, token, noon)).toBe(false);
    const [until, user, mac] = token.split(".");
    expect(docTokenValid(page, 3, `${Number(until) + day}.${user}.${mac}`, noon)).toBe(false);
    expect(docTokenValid(page, 3, `${until}.${user}.${mac!.slice(0, -1)}x`, noon)).toBe(false);
    expect(docTokenValid(page, 3, "", noon)).toBe(false);
  });

  it("names the person only by a one-way mark", () => {
    expect(signedDocPath(page, 1, "user_secret_id", noon)).not.toContain("user_secret_id");
  });
});

describe("keys kept out of a page", () => {
  it("masks keys and tokens, leaving the rest", () => {
    const html = `<script>const key="sk-or-v1-${"a".repeat(40)}";const gh="ghp_${"b".repeat(36)}";</script><p>Total: GH¢120</p>`;
    expect(redactSecrets(html)).toBe(`<script>const key="[redacted]";const gh="[redacted]";</script><p>Total: GH¢120</p>`);
  });
});
