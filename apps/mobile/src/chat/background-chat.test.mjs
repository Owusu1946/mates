import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { readRunStreamEvents } from '@muse-clone/client-core';
import { activitySnapshot, isActivityStatus } from './activity-snapshot.ts';

// Exercise the real generator with local transports; never load Expo or make network calls.
const compiled = ts.transpileModule(readFileSync(new URL('./background-chat.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;
function client(fetch) {
  const dependencies = {
    '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => 'run-A' } },
    'expo/fetch': { fetch }, './chat-model': { resolveApiUrl: () => 'https://local-fixture.invalid' },
    './chat-timing': { bindRunTiming() {} }, '@muse-clone/client-core': { readRunStreamEvents },
    './activity-snapshot': { activitySnapshot, isActivityStatus },
  };
  const exports = {};
  new Function('require', 'exports', 'setTimeout', compiled)(name => {
    assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
    return dependencies[name];
  }, exports, callback => { queueMicrotask(callback); return 0; });
  return exports;
}
const createdAt = '2026-12-05T10:00:00Z', updatedAt = '2026-12-05T10:00:12Z';
const step = { type: 'tool-call', toolCallId: 'workflow_A', result: { kind: 'step', phase: 'running', label: 'Checking your calendar', startedAt: createdAt, activity: [{ label: 'Checking your calendar', state: 'running' }] } };
const json = data => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
const getToken = async () => 'local-fixture-token';

test('SSE closure recovers cancellation at an unchanged sequence without losing recorded steps', async () => {
  const urls = [];
  const api = client(async url => {
    urls.push(url);
    if (url.includes('/events?')) {
      const event = { version: 1, sequence: 1, type: 'progress', timestamp: createdAt, payload: { content: [step], status: 'running', createdAt } };
      return new Response(`id: 1\ndata: ${JSON.stringify(event)}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    }
    return json({ run: { id: 'run-A', status: 'cancelled', sequence: 1, content: [step], createdAt, updatedAt } });
  });
  const values = [];
  for await (const value of api.backgroundChat(getToken, { chatId: 'chat-A', requestKey: 'fixture-request' }, new AbortController().signal)) values.push(value);
  assert.equal(urls.length, 2);
  assert.match(urls[1], /after=1$/);
  assert.equal(values[0].content[0].result.activityStatus, 'queued');
  const last = values.at(-1);
  assert.deepEqual(last.status, { type: 'incomplete', reason: 'cancelled' });
  assert.equal(last.metadata.custom.runStatus, 'cancelled');
  assert.equal(last.content[0].result.activity[0].state, 'cancelled');
  assert.equal(last.content[0].result.finishedAt, updatedAt);
});
test('a failed SSE transport can recover a waiting snapshot instead of reporting task failure', async () => {
  const api = client(async url => {
    if (url.includes('/events?')) throw Error('Local transport detached');
    return json({ run: { id: 'run-A', status: 'waiting', sequence: 0, content: [step], createdAt, updatedAt } });
  });
  const values = [];
  for await (const value of api.backgroundChat(getToken, { chatId: 'chat-A', requestKey: 'fixture-request' }, new AbortController().signal)) values.push(value);
  assert.equal(values.at(-1).metadata.custom.runStatus, 'waiting');
  assert.equal(values.at(-1).content[0].result.activity[0].state, 'waiting');
  assert.equal(values.at(-1).status, undefined);
});
test('Stop reports failure after bounded retries instead of silently claiming cancellation', async () => {
  let cancellations = 0;
  const api = client(async url => {
    if (url.includes('/cancel')) { cancellations++; return new Response(JSON.stringify({ error: { message: 'Unavailable' } }), { status: 503 }); }
    return json({ runs: [{ id: 'run-A', status: 'running' }] });
  });
  await assert.rejects(api.cancelBackgroundChat(getToken, 'chat-A'), /Unavailable/);
  assert.equal(cancellations, 3);
});
