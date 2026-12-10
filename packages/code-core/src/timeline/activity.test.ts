import { assert, test } from "vitest";
import type { CodeItem } from "../items.ts";
import { activityUrl, buildActivity, DEFAULT_ESTIMATE_MS, estimateFrom, ringInterval, ringValue } from "./activity.ts";

const MIN = 60_000;
const base = { runId: "r1", title: "Bakery", projectId: "p1", startedAtMs: 0, estimateMs: 4 * MIN };
const item = (values: Partial<CodeItem> & Pick<CodeItem, "type">) => ({ id: "i1", turn: 1, status: "completed", title: null, startedAt: null, completedAt: null, ...values }) as CodeItem;

test("the estimate is the middle of recent runs, kept between 1 and 15 minutes", () => {
  assert.equal(estimateFrom([]), DEFAULT_ESTIMATE_MS);
  assert.equal(estimateFrom([2 * MIN, 9 * MIN, 3 * MIN]), 3 * MIN);
  assert.equal(estimateFrom([5_000]), MIN);
  assert.equal(estimateFrom([60 * MIN]), 15 * MIN);
});

test("the ring moves steadily to 85% at the estimate, then slows, and never reads full while working", () => {
  assert.closeTo(ringValue(2 * MIN, 4 * MIN, "coding"), 0.425, 0.001);
  assert.closeTo(ringValue(4 * MIN, 4 * MIN, "coding"), 0.85, 0.001);
  assert.isBelow(ringValue(40 * MIN, 4 * MIN, "coding"), 0.97);
  assert.isAbove(ringValue(8 * MIN, 4 * MIN, "coding"), ringValue(6 * MIN, 4 * MIN, "coding"));
});

test("a stage the run has reached sets a floor: checking the work means most of it is done", () => {
  assert.equal(ringValue(5_000, 4 * MIN, "checking"), 0.8);
  assert.equal(ringValue(5_000, 4 * MIN, "pushing"), 0.9);
});

test("the interval shows the value now, and fills the rest later rather than sooner", () => {
  const now = 10 * MIN;
  const { from, to } = ringInterval(now, 0.5, 2 * MIN, 4 * MIN);
  assert.closeTo((now - from) / (to - from), 0.5, 0.001);
  assert.isAbove(to, now + MIN);
});

test("working, it says the step under way and runs the ring", () => {
  const props = buildActivity({ ...base, items: [item({ type: "file_change", status: "running", fileName: "src/menu.tsx" })], status: "coding", nowMs: MIN });
  assert.equal(props.tone, "working");
  assert.equal(props.text, "Editing menu.tsx");
  assert.isBelow(props.from, MIN);
  assert.isAbove(props.to, MIN);
  assert.equal(props.url, "mates://run/r1?name=Bakery&projectId=p1");
});

test("waiting on you, it holds the ring and asks", () => {
  const props = buildActivity({ ...base, items: [item({ type: "approval", status: "waiting", kind: "command", patterns: ["npm install"] })], status: "coding", nowMs: MIN });
  assert.deepEqual([props.tone, props.text, props.from === props.to], ["waiting", "Needs your OK", true]);
});

test("done, the ring is full and a tap opens what it built", () => {
  const props = buildActivity({ ...base, items: [], status: "done", nowMs: 3 * MIN });
  assert.deepEqual([props.tone, props.text, props.value], ["done", "Ready. Have a look", 1]);
  assert.equal(props.url, "mates://app-view?projectId=p1&name=Bakery");
  assert.equal(buildActivity({ ...base, projectId: null, items: [], status: "done", nowMs: MIN }).text, "Done");
  assert.equal(buildActivity({ ...base, items: [], status: "failed", nowMs: MIN }).tone, "failed");
});

test("names in links are escaped", () => {
  assert.equal(activityUrl("r1", "Ama & Co", null, false), "mates://run/r1?name=Ama%20%26%20Co");
});
