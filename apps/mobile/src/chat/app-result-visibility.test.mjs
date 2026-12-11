import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appResultVisibility } from './app-result-visibility.ts';

const visible = (message, extra = {}) => appResultVisibility({ kind: 'results', message, hasAnswer: true, threadRunning: false, ...extra });

test('imported live background messages wait for prose and never offer follow-ups', () => {
  const message = { status: { type: 'complete', reason: 'unknown' }, metadata: { custom: { live: true, runStatus: 'running' } } };
  assert.deepEqual(visible(message, { hasAnswer: false }), { showResults: false, showFollowUps: false });
  assert.deepEqual(visible(message), { showResults: true, showFollowUps: false });
});

test('local streaming follows the same answer-first rule', () => {
  const message = { status: { type: 'running' } };
  assert.deepEqual(visible(message, { threadRunning: true, hasAnswer: false }), { showResults: false, showFollowUps: false });
  assert.deepEqual(visible(message, { threadRunning: true }), { showResults: true, showFollowUps: false });
});

test('suggestions require completed prose, including the recorded run outcome', () => {
  assert.equal(visible({ status: { type: 'complete' } }).showFollowUps, true);
  for (const runStatus of ['queued', 'running', 'waiting', 'failed', 'cancelled']) {
    assert.equal(visible({ status: { type: 'complete' }, metadata: { custom: { runStatus } } }).showFollowUps, false);
  }
  assert.equal(visible({ status: { type: 'complete' }, metadata: { custom: { runStatus: 'completed' } } }).showFollowUps, true);
  for (const reason of ['cancelled', 'error']) assert.equal(visible({ status: { type: 'incomplete', reason } }).showFollowUps, false);
  assert.equal(visible({}).showFollowUps, false);
  assert.equal(visible({ status: { type: 'complete' } }, { hasAnswer: false }).showFollowUps, false);
  assert.equal(visible({ status: { type: 'complete' } }, { threadRunning: true }).showFollowUps, false);
});

test('choices and failure notices remain available without prose', () => {
  for (const kind of ['choice', 'step']) assert.equal(visible({ status: { type: 'running' } }, { kind, hasAnswer: false }).showResults, true);
  assert.equal(visible({ status: { type: 'incomplete', reason: 'error' } }, { hasAnswer: false }).showResults, true);
});
