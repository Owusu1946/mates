import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callActivityAction } from '../src/call/call-activity-actions.ts';

test('Lock Screen controls address only the active call', () => {
  // Expo supplies the native activity ID as source, rather than the factory name.
  const event = target => ({ source: 'native-activity-A', target });
  const action = (e, callId = 'call-A', activityId = 'native-activity-A') => callActivityAction(e, callId, activityId);
  assert.equal(action(event('end:call-A')), 'end');
  assert.equal(action(event('speaker:call-A')), 'speaker');
  assert.equal(action(event('end:call-A'), 'call-B'), null);
  assert.equal(action(event('speaker:call-A'), 'call-B'), null);
  assert.equal(action(event('end:call-A'), null), null);
  assert.equal(action(event('end:call-A'), 'call-A', null), null);
  assert.equal(action(event('end:call-A'), 'call-A', 'native-activity-B'), null);
  assert.equal(action({ source: 'OtherWidget', target: 'end:call-A' }), null);
  assert.equal(action(event('other:call-A')), null);
});
