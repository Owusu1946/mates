import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isRoutineActivity, quietChatActivity } from './activity-visibility.ts';
test('quiet mode retains tracked timelines, errors and decisions while suppressing legacy filler', () => {
  assert.equal(quietChatActivity(undefined, 'local-account'), true);
  const step = { kind: 'step', phase: 'running', label: 'Preparing' };
  assert.equal(isRoutineActivity(step, true), true);
  assert.equal(isRoutineActivity({ ...step, activityStatus: 'running' }, true), false);
  assert.equal(isRoutineActivity({ ...step, activity: [{ label: 'Checking calendar', state: 'running' }] }, true), false);
  for (const phase of ['waiting', 'error']) assert.equal(isRoutineActivity({ ...step, phase }, false), false);
  assert.equal(isRoutineActivity({ ...step, approval: { category: 'send' } }, true), false);
});
