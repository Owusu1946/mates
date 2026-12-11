import { describe, expect, it } from "vitest";
import type { CodeItem } from "./items.js";
import { requestItem, SETUP_TOOL, setupSteps } from "./setup.js";
import { liveRun } from "./timeline/live.ts";
import { runLine } from "./timeline/line.ts";

const clock = () => {
  let second = 0;
  return () => new Date(Date.UTC(2026, 11, 10, 10, 0, second++));
};

describe("a run's setup, as steps", () => {
  it("each step finishes the one before it, and the last can fail", () => {
    const emitted: CodeItem[][] = [];
    const steps = setupSteps((items) => emitted.push(items), clock());
    steps.begin("computer", "Starting the computer");
    steps.begin("install", "Installing dependencies");
    steps.end(true);
    expect(emitted.map((batch) => batch.map((item) => [item.id, item.status]))).toEqual([
      [["setup-computer", "running"]],
      [["setup-computer", "completed"], ["setup-install", "running"]],
      [["setup-install", "failed"]],
    ]);
    expect(emitted[0]![0]).toMatchObject({ type: "dynamic_tool", toolName: SETUP_TOOL, title: "Starting the computer" });
    steps.end();
    expect(emitted).toHaveLength(3);
  });

  it("show in the timeline from the first second: your request, then the step under way", () => {
    const items = new Map<string, CodeItem>();
    const steps = setupSteps((batch) => batch.forEach((item) => items.set(item.id, item)), clock());
    items.set("task", requestItem("Make a site for my bakery", new Date(Date.UTC(2026, 11, 10, 9, 59, 59))));
    steps.begin("computer", "Starting the computer");
    steps.begin("install", "Installing dependencies");
    const view = liveRun([...items.values()], "cloning");
    expect(view.items).toEqual([{ type: "message", id: "task", author: "me", text: "Make a site for my bakery" }]);
    expect(view.live?.current?.label).toBe("Installing dependencies");
    expect(runLine([...items.values()], "cloning", "Bakery", null).text).toBe("Installing dependencies");
  });
});
