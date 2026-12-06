import { describe, expect, it } from "vitest";
import type { WorkflowCard } from "./integrations.js";
import { activityCard, mergeActivity, runActivity } from "./run-activity.js";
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

it("preserves earlier resumed segments without duplicating replayed updates", () => {
  const previous: WorkflowCard = { ...card, phase: "waiting", finishedAt: end, activity: [{ label: "Found calendar", state: "done", startedAt: start }, { label: "Waiting for approval", state: "waiting", startedAt: end }] };
  const nextStart = "2026-12-04T10:01:00.000Z";
  const next: WorkflowCard = { ...card, startedAt: nextStart, activity: [{ label: "Saving the approved event", state: "running", startedAt: nextStart }] };
  const merged = mergeActivity(previous, next);
  expect(merged.startedAt).toBe(start);
  expect(merged.activity).toHaveLength(3);
  expect(merged.activity?.[1]?.state).toBe("observed");
  expect(mergeActivity(merged, next)).toEqual(merged);
  const updated = { ...next, activity: [{ ...next.activity![0]!, state: "done" as const }, { label: "Preparing the answer", state: "running" as const, startedAt: "2026-12-04T10:01:10.000Z" }] };
  expect(mergeActivity(merged, updated).activity).toHaveLength(4);
});
it("reports a final failure even when an earlier stage already completed", () => {
  const done = { type: "tool-call", toolCallId: "workflow_old", result: activityCard(card, "completed", end) };
  const result = runActivity([done], "new", "failed", start, end);
  expect(result[0]?.result).toMatchObject({ activityStatus: "failed" });
  expect(result[1]).toBe(done);
});
it("replaces a resumed fallback without leaving an obsolete waiting receipt", () => {
  const waiting = runActivity([], "old", "waiting", start, end);
  const resumed = runActivity(waiting, "new", "running", "2026-12-04T10:01:00Z", end);
  expect(resumed).toHaveLength(1);
  expect(resumed[0]?.toolCallId).toBe("run_activity_new");
  expect(resumed[0]?.result).toMatchObject({ activityStatus: "running", startedAt: start });
});
it("keeps the initial elapsed-time origin when actual stages replace the fallback", () => {
  const fallback = runActivity([], "A", "running", start, start);
  const later = "2026-12-04T10:00:04.000Z";
  const next = { type: "tool-call", toolCallId: "workflow_A", result: { ...card, startedAt: later } };
  const result = runActivity([...fallback, next], "A", "running", start, later);
  expect(result).toHaveLength(1);
  expect((result[0]?.result as WorkflowCard).startedAt).toBe(start);
});

it("a later announced stage does not fabricate success for an earlier provider attempt", () => {
  const observed: WorkflowCard = { ...card, activity: [{ label: "Calendar lookup started", state: "observed" }, { label: "Preparing the answer", state: "running" }] };
  for (const status of ["completed", "failed", "waiting", "cancelled"] as const) {
    expect(activityCard(observed, status, end).activity?.[0]?.state).toBe("observed");
  }
});

it("never removes a specialist card just because its ID has a queue-like prefix", () => {
  const speaker = { type: "tool-call", toolCallId: "queued_speaker_A", result: { kind: "speaker", phase: "running" } };
  expect(runActivity([speaker], "A", "running", start, start)).toContain(speaker);
});
