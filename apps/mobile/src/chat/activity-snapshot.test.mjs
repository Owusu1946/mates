import assert from 'node:assert/strict';
import { test } from 'node:test';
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
