import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { publishAnswer, siteFiles, type SiteView } from "./code-sites.js";

vi.mock("./db/client.js", () => ({ getDb: () => ({}) }));

describe("publishing a project's files", () => {
  it("sends every file the snapshot lists, and nothing else", async () => {
    const zip = new JSZip();
    zip.file("index.html", "<h1>Bakery</h1>");
    zip.file("src/main.tsx", "render()");
    zip.file("stray.txt", "not listed");
    const archive = await zip.generateAsync({ type: "nodebuffer" });
    const files = await siteFiles(archive, [{ path: "index.html" }, { path: "src/main.tsx" }, { path: "../escape" }, { path: "missing.css" }]);
    expect(files.map((file) => [file.path, file.bytes.toString()])).toEqual([
      ["index.html", "<h1>Bakery</h1>"],
      ["src/main.tsx", "render()"],
    ]);
  });
});

describe("what the mate is told", () => {
  const site: SiteView = { name: "bakery", url: "https://bakery.askorin.app", status: "publishing", error: null, publishedAt: null, publishedRunId: null, behind: false, domain: null };

  it("says it's on its way, not live yet", () => {
    const answer = publishAnswer("Bakery", { site });
    expect(answer).toMatchObject({ publishing: true, address: "https://bakery.askorin.app" });
    expect(answer.next).toContain("going live at bakery.askorin.app");
  });

  it("asks for a name the first time, with a suggestion", () => {
    expect(publishAnswer("Bakery", { needsName: true, suggestions: ["bakery", "bakery-site"] })).toMatchObject({ suggestions: ["bakery.askorin.app", "bakery-site.askorin.app"], next: expect.stringContaining("suggesting bakery.askorin.app") });
  });

  it("offers free names when the one asked for is taken", () => {
    expect(publishAnswer("Bakery", { error: "bakery.askorin.app is taken.", suggestions: ["bakery-2"] })).toEqual({ error: "bakery.askorin.app is taken.", suggestions: ["bakery-2.askorin.app"], next: "Offer these free addresses instead and ask which they want." });
    expect(publishAnswer("Bakery", { error: "Publishing sites comes with the Pro and Max plans.", upgrade: true })).toEqual({ error: "Publishing sites comes with the Pro and Max plans." });
  });
});
