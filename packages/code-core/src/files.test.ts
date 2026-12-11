import { describe, expect, it } from "vitest";
import { fileKind, imageType, isSafePath, snapshotPaths, VIEW_LIMIT } from "./files.js";

describe("what a project's snapshot keeps", () => {
  it("keeps the source, never dependencies, build output or Git's folder, at any depth", () => {
    expect(
      snapshotPaths(["src/App.tsx", "node_modules/react/index.js", "dist/index.html", "apps/web/.next/cache/x", ".git/HEAD", "README.md", "packages/ui/node_modules/a.js", "public/out.png"]),
    ).toEqual(["src/App.tsx", "README.md", "public/out.png"]);
  });

  it("drops anything that isn't a plain path inside the project, and repeats", () => {
    expect(snapshotPaths(["../secret", "/etc/passwd", "a//b", "./src/a.ts", "src/a.ts", "C:/x", ""])).toEqual(["src/a.ts"]);
  });

  it("checks paths asked for later the same way", () => {
    expect(isSafePath("src/components/Menu.tsx")).toBe(true);
    expect(isSafePath("src/../../etc")).toBe(false);
    expect(isSafePath("/abs")).toBe(false);
  });
});

describe("how a file is shown", () => {
  it("code and text highlighted, Markdown rendered, images shown, the rest offered as a download", () => {
    expect(fileKind("src/App.tsx", 900)).toBe("code");
    expect(fileKind("Dockerfile", 200)).toBe("code");
    expect(fileKind("README.md", 900)).toBe("markdown");
    expect(fileKind("public/logo.svg", 900)).toBe("image");
    expect(fileKind("assets/font.woff2", 900)).toBe("other");
    expect(fileKind("src/huge.json", VIEW_LIMIT + 1)).toBe("other");
    expect(imageType("a/b.JPG".toLowerCase())).toBe("image/jpeg");
    expect(imageType("logo.svg")).toBe("image/svg+xml");
  });
});
