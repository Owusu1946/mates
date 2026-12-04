import { describe, expect, it } from "vitest";
import type { WorkflowCard } from "./integrations.js";
import { activityCard, runActivity } from "./run-activity.js";
const start = "2026-12-04T10:00:00.000Z", end = "2026-12-04T10:00:12.000Z";
const card: WorkflowCard = { kind: "step", phase: "running", label: "Checking your calendar", startedAt: start, activity: [{ label: "Finding the app", state: "done" }, { label: "Checking your calendar", state: "running" }] };
describe("truthful run activity", () => {
  it.each(["waiting", "failed", "cancelled"] as const)("retains completed history without calling %s successful", status => {
    const value = activityCard(card, status, end);
    expect(value.activityStatus).toBe(status);
    expect(value.activity?.[0]?.state).toBe("done");
    expect(value.activity?.[1]?.state).toBe(status === "failed" ? "error" : status);
    expect(value.finishedAt).toBe(end);
    expect(card.activity?.[1]?.state).toBe("running");
  });
  it("finishes recorded steps only on completion", () => {
    expect(activityCard(card, "completed", end).activity?.every(step => step.state === "done")).toBe(true);
  });
  it("keeps terminal step failures when the overall run finishes", () => {
    expect(activityCard({ ...card, activity: [{ label: "A failed lookup", state: "error" }] }, "completed", end).activity?.[0]?.state).toBe("error");
  });
  it("persists an honest fallback before any provider stage is reported", () => {
    const content = runActivity([], "A", "running", start, start);
    expect(content[0]?.result).toMatchObject({ activityStatus: "running", startedAt: start, label: "Working on your request" });
    expect((content[0]?.result as WorkflowCard).activity).toBeUndefined();
    expect(runActivity(content, "A", "waiting", start, end)[0]?.result).toMatchObject({ phase: "waiting", activityStatus: "waiting", finishedAt: end });
  });
  it("replaces the fallback with observed stages and preserves answers and approval cards", () => {
    const fallback = runActivity([], "A", "running", start, start);
    const text = { type: "text", text: "Partial answer" }, approval = { type: "tool-call", result: { kind: "approval", phase: "waiting", label: "Approve" } };
    const result = runActivity([...fallback, text, approval, { type: "tool-call", toolCallId: "workflow_A", result: card }], "A", "failed", start, end);
    expect(result).toHaveLength(3);
    expect(result[0]).toBe(text); expect(result[1]).toBe(approval);
    expect(result[2]?.result).toMatchObject({ activityStatus: "failed", activity: [{ state: "done" }, { state: "error" }] });
  });
  it("reopens only the fallback clock when the same durable execution resumes", () => {
    const paused = runActivity([], "A", "waiting", start, end);
    const resumed = runActivity(paused, "A", "running", start, end)[0]?.result as WorkflowCard;
    expect(resumed.startedAt).toBe(start); expect(resumed.finishedAt).toBeUndefined();
  });
});

it("does not duplicate a text-only completed receipt", () => {
  const initial = runActivity([], "text", "running", start, start);
  const done = { type: "tool-call", toolCallId: "workflow_text", result: activityCard({ kind: "step", phase: "running", label: "Working", activity: [], startedAt: start }, "completed", end) };
  expect(runActivity([...initial, done], "text", "completed", start, end)).toEqual([done]);
});
