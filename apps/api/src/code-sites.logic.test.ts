import { describe, expect, it } from "vitest";
import { nameCandidates, siteName, siteUrl } from "./code-sites.logic.js";

describe("site names", () => {
  it("makes a typed name plain", () => {
    expect(siteName("  Bakery ")).toEqual({ name: "bakery" });
    expect(siteName("bakery.askorin.app")).toEqual({ name: "bakery" });
    expect(siteUrl("bakery")).toBe("https://bakery.askorin.app");
  });

  it("says what to change", () => {
    expect(siteName("ab")).toEqual({ error: "Use at least 3 characters." });
    expect(siteName("a".repeat(41))).toEqual({ error: "Use at most 40 characters." });
    expect(siteName("ama's shop")).toEqual({ error: "Use only letters, numbers and dashes." });
    expect(siteName("-shop")).toEqual({ error: "Dashes go between words." });
    expect(siteName("my--shop")).toEqual({ error: "Dashes go between words." });
  });

  it("keeps our own names", () => {
    for (const name of ["api", "agents", "pages", "www", "clerk", "mates"]) expect(siteName(name)).toHaveProperty("error");
  });

  it("suggests valid names from the project's name", () => {
    expect(nameCandidates("Leaf & Ladle Café")).toEqual(["leaf-ladle-cafe", "leaf-ladle", "leaf-ladle-site", "leaf-ladle-online", "leaf-ladle-cafe-2", "leaf-ladle-cafe-3", "leaf-ladle-cafe-4", "leaf-ladle-cafe-5"]);
    expect(nameCandidates("Ab")[0]).toBe("ab-site");
    for (const name of nameCandidates("API")) expect(siteName(name)).toEqual({ name });
  });
});
