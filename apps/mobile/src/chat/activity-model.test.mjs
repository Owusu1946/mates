import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityStatus, activityLabel, activityElapsed, activityDuration, mateActivityHeadline } from './activity-model.ts';
const start = '2026-12-04T10:00:00.000Z';
const end = '2026-12-04T10:00:12.000Z';
const card = { kind: 'step', phase: 'running', label: 'Checking your calendar', startedAt: start };

test('detaching or loading an old running card does not claim it stopped or completed', () => {
  assert.equal(activityStatus(card, false), 'unknown');
  assert.equal(activityStatus(card, true), 'running');
  assert.equal(activityStatus({ ...card, activityStatus: 'queued' }, true), 'queued');
  assert.equal(activityStatus(card, false, { type: 'incomplete', reason: 'cancelled' }), 'stopping');
  assert.equal(activityStatus(card, false, { type: 'incomplete', reason: 'error' }), 'unknown');
});
test('authoritative outcomes survive message imports and legacy cards remain readable', () => {
  for (const status of ['waiting', 'completed', 'failed', 'cancelled']) assert.equal(activityStatus({ ...card, activityStatus: status }, false), status);
  assert.equal(activityStatus({ ...card, phase: 'waiting' }, false), 'waiting');
  assert.equal(activityStatus({ ...card, phase: 'done' }, false), 'completed');
  assert.equal(activityStatus({ ...card, phase: 'error', label: 'Stopped' }, false), 'cancelled');
  assert.equal(activityLabel(card, 'failed'), 'Couldn’t finish');
  assert.equal(activityLabel({ ...card, activity: [{ state: 'error' }] }, 'completed'), 'Finished with issues');
});
test('elapsed time comes from timestamps and freezes on waiting or completion', () => {
  const now = Date.parse(start) + 65000;
  assert.equal(activityElapsed(card, 'running', now), 65);
  for (const status of ['waiting', 'completed', 'failed', 'cancelled']) assert.equal(activityElapsed({ ...card, finishedAt: end }, status, now), 12);
  assert.equal(activityElapsed(card, 'unknown', now), null);
  assert.equal(activityElapsed({ ...card, startedAt: 'bad date' }, 'running', now), null);
  assert.equal(activityElapsed({ ...card, finishedAt: 'bad date' }, 'completed', now), null);
  assert.equal(activityElapsed({ ...card, finishedAt: start }, 'completed', now), 0);
  assert.equal(activityElapsed(card, 'running', Date.parse(start) - 1), null);
  assert.equal(activityDuration(65), '1m 5s');
  assert.equal(activityDuration(3601), '1h 0m');
});

test('confirmed server outcomes take priority over a local Stop or transport error', () => {
  assert.equal(activityStatus({ ...card, activityStatus: 'cancelled' }, false, { type: 'incomplete', reason: 'cancelled' }), 'cancelled');
  assert.equal(activityStatus({ ...card, activityStatus: 'completed', phase: 'done' }, false, { type: 'incomplete', reason: 'error' }), 'completed');
});


test('the current running step wins over an anonymous card headline', () => {
  const research = { ...card, label: 'Working on your request', activity: [
    { label: 'Searching the web', state: 'done' },
    { label: 'Reading 8 sources', state: 'running' },
  ] };
  assert.equal(activityLabel(research, 'running'), 'Reading 8 sources');
});


test('simple chat and anonymous receipts have a safe named headline', () => {
  assert.equal(mateActivityHeadline({ mateName: 'Accra Boy' }), 'Accra Boy is on it');
  for (const label of ['', 'Working on your request', 'Working on your request…', 'Queued', 'Waiting for your input']) {
    assert.equal(mateActivityHeadline({ mateName: 'Accra Boy', card: { ...card, label } }), 'Accra Boy is on it');
  }
  assert.equal(mateActivityHeadline({ mateName: 'Accra Boy', status: 'queued' }), 'Accra Boy is queued');
});

test('reported search, browser, app and code labels stay intact and named', () => {
  for (const label of ['Searching the web', 'Reading 8 sources', 'Opening the browser', 'Checking your calendar', 'Running tests']) {
    const state = { ...card, label: 'Working on your request', activity: [{ label, state: 'running' }] };
    assert.equal(mateActivityHeadline({ mateName: 'Accra Boy', card: state }), `Accra Boy: ${label}`);
  }
  const named = { ...card, label: 'Accra Boy is checking sources' };
  assert.equal(mateActivityHeadline({ mateName: 'Accra Boy', card: named }), named.label);
});

test('completed research does not invent a current research task', () => {
  const state = { ...card, label: 'Working on your request', activity: [{ label: 'Reading 8 sources', state: 'done' }] };
  assert.equal(mateActivityHeadline({ mateName: 'Accra Boy', card: state }), 'Accra Boy is on it');
});

test('unresolved templates and raw copy keys never reach the headline', () => {
  for (const label of ['{mate_name} is thinking', '{{mateName}} is reading', 'chat_activity_running', 'mate_name', 'Reading {count} sources']) {
    const state = { ...card, label, activity: [{ label, state: 'running' }] };
    assert.equal(mateActivityHeadline({ mateName: 'Accra Boy', card: state }), 'Accra Boy is on it');
  }
  assert.equal(mateActivityHeadline({ mateName: '{mate_name}' }), 'Your mate is on it');
  assert.equal(mateActivityHeadline({ mateName: '  ' }), 'Your mate is on it');
  const state = { ...card, activity: [{ label: '{unfilled}', state: 'running' }] };
  assert.equal(mateActivityHeadline({ mateName: 'Accra Boy', card: state }), 'Accra Boy: Checking your calendar');
});

test('terminal and disconnected headlines retain their status', () => {
  for (const status of ['completed', 'cancelled', 'failed', 'waiting', 'unknown', 'stopping']) {
    assert.equal(mateActivityHeadline({ mateName: 'Accra Boy', card, status }), activityLabel(card, status));
  }
});
