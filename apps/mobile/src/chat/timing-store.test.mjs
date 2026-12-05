import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChatTimings, isUsefulCard } from './timing-store.ts';

function setup() { let time = 100; const events = []; return { timings: createChatTimings(() => time, (...args) => events.push(args)), events, at: value => { time = value; } }; }
test('first text, useful content and terminal delivery have independent first observations', () => {
  const { timings, events, at } = setup();
  timings.markSend(); at(150); timings.bind('run'); at(200);
  timings.terminal('run', 'waiting'); timings.terminal('run', 'completed');
  at(215); timings.firstUseful('run'); timings.firstUseful('run');
  assert.equal(timings.firstText('run'), 115); assert.equal(timings.firstText('run'), null);
  assert.deepEqual(events, [['send_terminal', 100, 'waiting', 'run'], ['send_first_useful', 115, 'ok', 'run']]);
});
test('unknown, expired, invalid-clock and evicted runs never invent a duration', () => {
  const { timings, events, at } = setup();
  assert.equal(timings.firstText('recovered'), null); timings.terminal('recovered', 'completed');
  timings.markSend(); timings.bind('old'); at(600101); timings.firstUseful('old');
  at(100); timings.markSend(); timings.bind('clock'); at(99); assert.equal(timings.firstText('clock'), null);
  at(100); for (let i=0; i<21; i++) { timings.markSend(); timings.bind(`run-${i}`); }
  assert.equal(timings.firstText('run-0'), null); assert.equal(timings.firstText('run-20'), 0);
  assert.deepEqual(events, []);
});
test('navigation reports once, and telemetry failure leaves timing functions usable', () => {
  const { timings, events, at } = setup(); timings.navigationLayout(); timings.markNavigation(); at(130); timings.navigationLayout(); timings.navigationLayout();
  assert.deepEqual(events, [['navigation_layout', 30, 'ok', undefined]]);
  const failing = createChatTimings(() => 1, () => { throw Error('sink'); }); failing.markSend(); failing.bind('run'); assert.doesNotThrow(() => failing.firstUseful('run'));
});
test('progress, running document builds and speaker markers are not useful results', () => {
  for (const card of [{kind:'step',phase:'done'}, {kind:'speaker',phase:'done'}, {kind:'deck',phase:'running'}, {kind:'results',phase:'error'}, null]) assert.equal(isUsefulCard(card), false);
  for (const card of [{kind:'rides',phase:'done'}, {kind:'connection',phase:'waiting'}, {kind:'plan',phase:'waiting'}, {kind:'deck',phase:'done'}]) assert.equal(isUsefulCard(card), true);
});
