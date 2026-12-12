import assert from "node:assert/strict";
import { test } from "node:test";
import { runActivity } from "./activity.ts";
import { applyRunEvent, applyRunSnapshot, retryDelay, settledContent, startProgress } from "./runProgress.ts";

const event = (sequence, payload, type = "progress") => ({ version: 1, sequence, type, timestamp: "2026-11-26T10:00:00Z", payload });
const text = (value) => ({ type: "text", text: value });

test("each event replaces the content: it carries the whole reply so far", () => {
  let progress = startProgress();
  progress = applyRunEvent(progress, event(1, { status: "running", content: [text("Look")] }));
  progress = applyRunEvent(progress, event(2, { status: "running", content: [text("Looking at Thursday")] }));
  assert.deepEqual(progress.content, [text("Looking at Thursday")]);
  assert.equal(progress.cursor, 2);
  assert.equal(progress.settled, false);
});

test("a replayed or older event changes nothing, so reconnecting never doubles text", () => {
  const progress = applyRunEvent(startProgress(), event(3, { status: "running", content: [text("abc")] }));
  assert.equal(applyRunEvent(progress, event(3, { status: "running", content: [text("abc")] })), progress);
  assert.equal(applyRunEvent(progress, event(2, { status: "running", content: [text("a")] })), progress);
});

test("an event without content keeps what's there; a settled status ends the run", () => {
  let progress = applyRunEvent(startProgress(), event(1, { status: "running", content: [text("Done soon")] }));
  progress = applyRunEvent(progress, event(2, { status: "completed" }, "run.completed"));
  assert.deepEqual(progress.content, [text("Done soon")]);
  assert.equal(progress.settled, true);
  assert.equal(applyRunEvent(startProgress(), event(1, { status: "waiting" })).settled, true);
  assert.equal(applyRunEvent(startProgress(), event(1, { status: "queued", handoff: "deadline" })).settled, false);
});

test("a polled snapshot follows the same cursor, and a failed run says why", () => {
  let progress = applyRunEvent(startProgress(), event(4, { status: "running", content: [text("Found 3")] }));
  assert.equal(applyRunSnapshot(progress, { sequence: 3, content: [], status: "running", error: null }), progress);
  progress = applyRunSnapshot(progress, { sequence: 5, content: [text("Found 3 hostels")], status: "failed", error: "The site was down." });
  assert.equal(progress.settled, true);
  assert.deepEqual(settledContent(progress), [text("Found 3 hostels"), text("The site was down.")]);
  assert.deepEqual(settledContent({ ...progress, status: "completed" }), [text("Found 3 hostels")]);
});

test("retries wait longer each time, up to a cap, with jitter", () => {
  assert.equal(retryDelay(0, { random: () => 0 }), 250);
  assert.equal(retryDelay(0, { random: () => 1 }), 500);
  assert.equal(retryDelay(3, { random: () => 1 }), 4000);
  assert.equal(retryDelay(20, { random: () => 1 }), 10_000);
  assert.equal(retryDelay(20, { random: () => 0 }), 5000);
});

const info = { id: 'A', createdAt: '2026-12-04T10:00:00Z', updatedAt: '2026-12-04T10:00:12Z' };
const observed = { type: 'tool-call', toolCallId: 'workflow_A', result: { kind: 'step', phase: 'done', label: 'Done', startedAt: info.createdAt, activity: [{ label: 'Find app', state: 'done' }, { label: 'Check calendar', state: 'running' }] } };
const activitySnapshot = (content, status, info) => runActivity(content, info.id, status, info.createdAt, info.updatedAt);

test('legacy waiting snapshots keep observed stages without claiming completion', () => {
  const card = activitySnapshot([observed], 'waiting', info)[0].result;
  assert.equal(card.phase, 'waiting'); assert.equal(card.activityStatus, 'waiting');
  assert.deepEqual(card.activity.map(s => s.state), ['done', 'waiting']);
  assert.equal(card.finishedAt, info.updatedAt);
  assert.equal(observed.result.activity[1].state, 'running');
});

test('replayed snapshots do not accumulate fallback rows or duplicate observed steps', () => {
  const initial = activitySnapshot([], 'running', info);
  const updated = activitySnapshot([...initial, observed], 'failed', info);
  assert.equal(updated.length, 1);
  assert.deepEqual(updated[0].result.activity.map(s => s.state), ['done', 'error']);
  assert.deepEqual(activitySnapshot(updated, 'failed', info), updated);
});

test('a queued handoff pauses the current stage and a running snapshot resumes it', () => {
  const queued = activitySnapshot([{ ...observed, result: { ...observed.result, phase: 'running' } }], 'queued', info);
  assert.equal(queued[0].result.activityStatus, 'queued');
  assert.equal(queued[0].result.activity[1].state, 'waiting');
  assert.equal(queued[0].result.finishedAt, undefined);
  const resumed = activitySnapshot(queued, 'running', info)[0].result;
  assert.equal(resumed.startedAt, info.createdAt);
  assert.equal(resumed.activity[1].state, 'running');
});

test('research headlines survive server generic labels, replay and queued handoffs', () => {
  const research = { ...observed, result: { ...observed.result, phase: 'running', activityStatus: 'running', label: 'Working on your request', activity: [
    { label: 'Searching the web', state: 'done' }, { label: 'Reading 8 sources', state: 'running' },
  ] } };
  const initial = activitySnapshot([research], 'running', info);
  const replay = activitySnapshot(initial, 'running', info);
  const queued = activitySnapshot(replay, 'queued', info);
  const resumed = activitySnapshot(queued, 'running', info);
  for (const result of [initial, replay, resumed]) {
    assert.equal(result.length, 1);
    assert.equal(result[0].result.label, 'Reading 8 sources');
  }
  assert.equal(research.result.label, 'Working on your request');
});

test('fallback receipts preserve a useful saved label and its steps on replay', () => {
  const fallback = { type: 'tool-call', toolCallId: 'run_activity_A', result: {
    kind: 'step', phase: 'running', label: 'Reading 8 sources', activityStatus: 'running',
  } };
  assert.equal(activitySnapshot([fallback], 'running', info)[0].result.label, 'Reading 8 sources');
});
