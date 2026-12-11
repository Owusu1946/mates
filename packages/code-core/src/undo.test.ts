import { describe, expect, it } from "vitest";
import { changedPaths, planUndo, undoResult } from "./undo.js";

describe("undoing a run", () => {
  it("puts back what the run changed, removes what it created, and keeps what you've changed since", () => {
    const steps = planUndo([
      { path: "src/App.tsx", before: "b1", after: "a1", current: "a1" },
      { path: "hello.txt", before: null, after: "a2", current: "a2" },
      { path: "README.md", before: "b3", after: "a3", current: "yours" },
      { path: "gone.css", before: "b4", after: null, current: null },
      { path: "same.ts", before: "b5", after: "a5", current: "b5" },
      { path: "deleted-by-you.ts", before: "b6", after: "a6", current: null },
    ]);
    expect(steps).toEqual([
      { path: "src/App.tsx", action: "restore", blob: "b1" },
      { path: "hello.txt", action: "delete" },
      { path: "README.md", action: "keep" },
      { path: "gone.css", action: "restore", blob: "b4" },
      { path: "same.ts", action: "none" },
      { path: "deleted-by-you.ts", action: "keep" },
    ]);
    expect(undoResult(steps)).toEqual({ restored: ["src/App.tsx", "hello.txt", "gone.css"], kept: ["README.md", "deleted-by-you.ts"] });
  });

  it("reads git's NUL-separated list of changed paths", () => {
    expect(changedPaths("src/App.tsx\0with space.txt\0")).toEqual(["src/App.tsx", "with space.txt"]);
  });
});
