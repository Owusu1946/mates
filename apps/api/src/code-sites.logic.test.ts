import { describe, expect, it } from "vitest";
import { buildFailure, customDomain, dnsRecords, nameCandidates, registeredDomain, siteBehind, siteName, siteUrl } from "./code-sites.logic.js";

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

describe("site updates", () => {
  const at = new Date("2026-12-11T10:00:00Z");
  const site = { status: "live", publishedAt: at, publishedCommit: "abc" };

  it("has an update when the project's commit moved on", () => {
    expect(siteBehind(site, { commit: "abc", createdAt: new Date("2026-12-11T11:00:00Z") })).toBe(false);
    expect(siteBehind(site, { commit: "def", createdAt: at })).toBe(true);
  });

  it("goes by time for files kept without a commit", () => {
    expect(siteBehind({ ...site, publishedCommit: null }, { commit: null, createdAt: new Date("2026-12-11T11:00:00Z") })).toBe(true);
  });

  it("has none before the first publish, or once unpublished", () => {
    expect(siteBehind({ ...site, publishedAt: null }, { commit: "def", createdAt: at })).toBe(false);
    expect(siteBehind({ ...site, status: "unpublished" }, { commit: "def", createdAt: at })).toBe(false);
  });

  it("says why a build didn't go live", () => {
    expect(buildFailure({ readyState: "ERROR", errorMessage: "Command \"npm run build\" exited with 1." })).toBe("The site didn’t build: Command \"npm run build\" exited with 1. Ask your mate to fix the build, then publish again.");
    expect(buildFailure({ readyState: "ERROR" })).toBe("The site didn’t build. Ask your mate to fix the build, then publish again.");
    expect(buildFailure({ readyState: "BUILDING" })).toBe("The build took too long. Try publishing again.");
  });
});

describe("your own domain", () => {
  it("takes a domain however it's pasted", () => {
    expect(customDomain(" https://BakeryGH.com/menu ")).toEqual({ domain: "bakerygh.com" });
    expect(customDomain("shop.bakerygh.com.")).toEqual({ domain: "shop.bakerygh.com" });
  });

  it("refuses what isn't a domain you own", () => {
    expect(customDomain("bakery")).toHaveProperty("error");
    expect(customDomain("bakery.askorin.app")).toHaveProperty("error");
    expect(customDomain("x.vercel.app")).toHaveProperty("error");
  });

  it("knows the part that was bought, under country domains too", () => {
    expect(registeredDomain("shop.bakerygh.com")).toBe("bakerygh.com");
    expect(registeredDomain("www.bakery.com.gh")).toBe("bakery.com.gh");
    expect(registeredDomain("bakery.gh")).toBe("bakery.gh");
  });

  it("gives the domain itself A records, with www and Vercel's ownership check", () => {
    const config = { recommendedIPv4: [{ rank: 2, value: ["76.76.21.21"] }, { rank: 1, value: ["216.198.79.1", "64.29.17.1"] }], recommendedCNAME: [{ rank: 1, value: "abc.vercel-dns-017.com." }] };
    expect(dnsRecords("bakerygh.com", config, [{ type: "TXT", domain: "_vercel.bakerygh.com", value: "vc-domain-verify=bakerygh.com,123" }], true)).toEqual([
      { type: "A", host: "@", value: "216.198.79.1" },
      { type: "A", host: "@", value: "64.29.17.1" },
      { type: "CNAME", host: "www", value: "abc.vercel-dns-017.com." },
      { type: "TXT", host: "_vercel", value: "vc-domain-verify=bakerygh.com,123" },
    ]);
  });

  it("gives a name under the domain a CNAME", () => {
    expect(dnsRecords("shop.bakery.com.gh", { recommendedCNAME: [{ rank: 1, value: "abc.vercel-dns-017.com" }] })).toEqual([{ type: "CNAME", host: "shop", value: "abc.vercel-dns-017.com." }]);
  });
});
