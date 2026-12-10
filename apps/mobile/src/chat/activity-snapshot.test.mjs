import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mateActivityHeadline } from './activity-model.ts';
import { activitySnapshot, isActivityStatus } from './activity-snapshot.ts';
const info = { id: 'A', createdAt: '2026-12-04T10:00:00Z', updatedAt: '2026-12-04T10:00:12Z' };
const observed = { type: 'tool-call', toolCallId: 'workflow_A', result: { kind: 'step', phase: 'done', label: 'Done', startedAt: info.createdAt, activity: [{ label: 'Find app', state: 'done' }, { label: 'Check calendar', state: 'running' }] } };
test('legacy waiting snapshots keep observed stages without claiming completion', () => {
  const card = activitySnapshot([observed], 'waiting', info)[0].result;
  assert.equal(card.phase, 'waiting'); assert.equal(card.activityStatus, 'waiting');
  assert.deepEqual(card.activity.map(s => s.state), ['done', 'waiting']);
  assert.equal(card.finishedAt, info.updatedAt);
  assert.equal(observed.result.activity[1].state, 'running');
});
test('cancellation without a new sequence still produces a durable stopped receipt', () => {
  const stopped = activitySnapshot([], 'cancelled', info);
  assert.equal(stopped[0].result.activityStatus, 'cancelled');
  assert.equal(stopped[0].result.finishedAt, info.updatedAt);
  assert.equal(stopped[0].result.activity, undefined);
  assert.deepEqual(activitySnapshot(stopped, 'cancelled', info), stopped);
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
test('specialist results, answers and approval controls are preserved verbatim', () => {
  const text = { type: 'text', text: 'Partial findings' };
  const approval = { type: 'tool-call', result: { kind: 'approval', phase: 'waiting', label: 'Send?' } };
  const done = { type: 'tool-call', result: { kind: 'step', phase: 'done', activityStatus: 'completed', label: 'Earlier stage' } };
  const result = activitySnapshot([text, approval, done, observed], 'cancelled', info);
  assert.equal(result[0], text); assert.equal(result[1], approval); assert.equal(result[2], done);
  assert.equal(result[3].result.activity[1].state, 'cancelled');
  assert.equal(isActivityStatus('unknown'), false); assert.equal(isActivityStatus('constructor'), false);
});

test('resumed runs replace obsolete generic receipts and retain the original elapsed origin', () => {
  const paused = activitySnapshot([], 'waiting', info);
  const next = activitySnapshot(paused, 'running', { ...info, id: 'B', createdAt: '2026-12-04T10:01:00Z' });
  assert.equal(next.length, 1);
  assert.equal(next[0].toolCallId, 'run_activity_B');
  assert.equal(next[0].result.startedAt, info.createdAt);
  assert.equal(next[0].result.finishedAt, undefined);
});
test('a failed run still gets a failure receipt when earlier observed work completed', () => {
  const complete = { ...observed, result: { ...observed.result, activityStatus: 'completed' } };
  const result = activitySnapshot([complete], 'failed', info);
  assert.equal(result.length, 2);
  assert.equal(result[0].result.activityStatus, 'failed');
  assert.equal(result[1], complete);
});

test('specialist cards survive even if their ID resembles a generic queue placeholder', () => {
  const speaker = { type: 'tool-call', toolCallId: 'queued_speaker_A', result: { kind: 'speaker', phase: 'running' } };
  assert.ok(activitySnapshot([speaker], 'running', info).includes(speaker));
});


test('running snapshots retain a useful label before activity steps arrive', () => {
  const part = { type: 'tool-call', toolCallId: 'workflow_A', result: {
    kind: 'step', phase: 'running', label: 'Searching the web', activityStatus: 'running',
  } };
  const result = activitySnapshot([part], 'running', info);
  assert.equal(result[0].result.label, 'Searching the web');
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
    assert.equal(mateActivityHeadline({ mateName: 'Accra Boy', card: result[0].result }), 'Accra Boy: Reading 8 sources');
  }
  assert.equal(research.result.label, 'Working on your request');
});

test('fallback receipts preserve a useful saved label and its steps on replay', () => {
  const fallback = { type: 'tool-call', toolCallId: 'run_activity_A', result: {
    kind: 'step', phase: 'running', label: 'Reading 8 sources', activityStatus: 'running',
  } };
  assert.equal(activitySnapshot([fallback], 'running', info)[0].result.label, 'Reading 8 sources');
});
