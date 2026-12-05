import assert from "node:assert/strict";
import { test } from "node:test";
import { isEnded, toRoutine, toRun, toSpec, type ApiRoutine, type Routine } from "./routines.logic.ts";

const api = (change: Partial<ApiRoutine> = {}, spec: Partial<ApiRoutine["spec"]> = {}): ApiRoutine => ({
  id: "r1",
  title: "Morning brief",
  chatId: "mate_m1",
  spec: { title: "Morning brief", prompt: "Brief me on my day.", frequency: "daily", timezone: "Africa/Accra", time: "07:00", weekday: null, onceAt: null, ...spec },
  version: 3,
  status: "active",
  nextRunAt: "2026-11-25T07:00:00.000Z",
  ...change,
});
const mateOf = (chatId: string | null) => (chatId === "mate_m1" ? "m1" : "lead");

test("a routine from the API as the page shows it", () => {
  const routine = toRoutine(api(), mateOf);
  assert.deepEqual(routine, { id: "r1", name: "Morning brief", task: "Brief me on my day.", mateId: "m1", days: [0, 1, 2, 3, 4, 5, 6], time: "7:00", on: true, drafted: false, once: null, nextAt: Date.parse("2026-11-25T07:00:00.000Z"), version: 3, timezone: "Africa/Accra" });
  assert.deepEqual(toRoutine(api({}, { frequency: "weekly", weekday: 7, time: "17:30" }), mateOf).days, [0], "ISO Sunday is the page's 0");
  assert.deepEqual(toRoutine(api({}, { frequency: "weekly", weekday: 5 }), mateOf).days, [5]);
  const draft = toRoutine(api({ status: "draft", chatId: null }), mateOf);
  assert.equal(draft.on, false);
  assert.equal(draft.drafted, true);
  assert.equal(draft.nextAt, null);
  assert.equal(draft.mateId, "lead");
  assert.equal(toRoutine(api({}, { frequency: "once", onceAt: "2026-11-28T15:00:00.000Z" }), mateOf).once, Date.parse("2026-11-28T15:00:00.000Z"));
});

test("ended routines aren't listed", () => {
  assert.equal(isEnded(api({ status: "cancelled" })), true);
  assert.equal(isEnded(api({ status: "finished" })), true);
  assert.equal(isEnded(api({ status: "paused" })), false);
});

test("the page's routine back as the API's spec, or why it can't be", () => {
  const routine: Routine = toRoutine(api(), mateOf);
  assert.deepEqual(toSpec(routine), { spec: { title: "Morning brief", prompt: "Brief me on my day.", timezone: "Africa/Accra", time: "07:00", frequency: "daily", weekday: null, onceAt: null } });
  assert.deepEqual(toSpec({ ...routine, days: [0], time: "9:30" }), { spec: { title: "Morning brief", prompt: "Brief me on my day.", timezone: "Africa/Accra", time: "09:30", frequency: "weekly", weekday: 7, onceAt: null } });
  const wednesday = toSpec({ ...routine, days: [3] });
  assert.ok("spec" in wednesday && wednesday.spec.weekday === 3);
  assert.deepEqual(toSpec({ ...routine, days: [1, 4] }), { error: "Routines run every day, or on one day a week." });
  assert.deepEqual(toSpec({ ...routine, days: [] }), { error: "Routines run every day, or on one day a week." });
  assert.deepEqual(toSpec({ ...routine, name: "  " }), { error: "Give it a name and say what to do." });
  const once = toSpec({ ...routine, once: Date.parse("2026-11-28T15:00:00.000Z") });
  assert.ok("spec" in once && once.spec.frequency === "once" && once.spec.onceAt === "2026-11-28T15:00:00.000Z");
});

test("a past run's status in the phone's words", () => {
  assert.deepEqual(toRun({ id: "d1", scheduledFor: "2026-11-24T07:00:00.000Z", status: "done", error: null }), { id: "d1", at: Date.parse("2026-11-24T07:00:00.000Z"), status: "done", summary: "Done" });
  assert.equal(toRun({ id: "d2", scheduledFor: "2026-11-24T07:00:00.000Z", status: "queued", error: null }).summary, "Starting");
  assert.equal(toRun({ id: "d3", scheduledFor: "2026-11-24T07:00:00.000Z", status: "failed", error: "boom" }).status, "failed");
  assert.equal(toRun({ id: "d4", scheduledFor: "2026-11-24T07:00:00.000Z", status: "needs_input", error: null }).summary, "Needs you");
});
