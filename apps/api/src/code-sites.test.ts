import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { siteFiles } from "./code-sites.js";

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
