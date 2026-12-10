import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as followModel from './chat-scroll-follow.ts';

// Exercise the callbacks actually wired into ChatScreen and ChatBody. The
// native list is replaced with a recorder; no React Native test renderer needed.
const source = readFileSync(new URL('./chat-thread.tsx', import.meta.url), 'utf8');
const tree = ts.createSourceFile('chat-thread.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const callbackNames = ['clearSettleTimer', 'scrollToEndIfFollowing', 'scrollToBottom', 'followToEnd', 'stopFollowing', 'beginUserScroll', 'onScrollMetrics', 'onMomentumEnd', 'onDragEnd'];
const transpile = code => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const screen = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'ChatScreen');
const body = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'ChatBody');
const screenDeclarations = screen.body.statements.filter(ts.isVariableStatement)
  .flatMap(node => node.declarationList.declarations)
  .filter(node => callbackNames.includes(node.name.getText(tree)));
assert.equal(screenDeclarations.length, callbackNames.length);
const dragDeclaration = body.body.statements.filter(ts.isVariableStatement)
  .flatMap(node => node.declarationList.declarations).find(node => node.name.getText(tree) === 'onScrollEndDrag');
const runStart = screen.body.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && node.expression.expression.getText(tree) === 'useAuiEvent');

function mount(hasTarget = false) {
  const calls = [];
  const frames = new Map();
  const events = {};
  let frameId = 0;
  const follow = { current: followModel.createScrollFollowState(1000, 5000, hasTarget) };
  const targetPending = { current: hasTarget };
  const context = {
    ...followModel, follow, targetPending, recoveryFrame: { current: null },
    userScrolling: { current: false }, settleTimer: { current: null },
    listRef: { current: { scrollToEnd: args => calls.push(args) } },
    useCallback: callback => callback, useAuiEvent: (name, callback) => { events[name] = callback; },
    setPinnedToLatest: () => {}, reducedMotion: true,
    requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout: () => 1, clearTimeout: () => {}, Date,
    scrollDistance: event => {
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      return contentSize.height - contentOffset.y - layoutMeasurement.height;
    },
  };
  const code = screenDeclarations.map(node => `const ${node.getText(tree)};`).join('\n')
    + `\n${runStart.getText(tree)}\nconst ${dragDeclaration.getText(tree)};`
    + `\nglobalThis.handlers={${callbackNames.join(',')},onScrollEndDrag};`;
  runInNewContext(transpile(code), context);
  return { ...context.handlers, follow, targetPending, calls, events, flush: () => {
    for (const [id, callback] of frames) { frames.delete(id); callback(); }
  } };
}
const release = (distance, velocity = 0, remainingDistance = 0) => ({ nativeEvent: {
  contentSize: { height: 2000 }, layoutMeasurement: { height: 600 },
  contentOffset: { y: 1400 - distance }, velocity: { y: velocity },
  targetContentOffset: { y: 1400 - distance + remainingDistance },
} });

test('notification navigation survives content growth, recovery and programmatic momentum-end', () => {
  const chat = mount(true);
  chat.onScrollMetrics(900);
  chat.onMomentumEnd(20);
  chat.flush();
  chat.targetPending.current = false; // Router clears params after landing.
  chat.followToEnd();
  chat.onScrollMetrics(900);
  chat.flush();
  assert.equal(chat.follow.current.pinLatest, false);
  assert.equal(chat.calls.length, 0);
});

test('a notification arriving in the current chat cancels queued recovery', () => {
  const chat = mount();
  chat.onScrollMetrics(900);
  chat.targetPending.current = true;
  chat.stopFollowing();
  chat.flush();
  chat.targetPending.current = false;
  chat.followToEnd();
  assert.equal(chat.calls.length, 0);
});

test('slow drag released at bottom resumes following without any momentum-end event', () => {
  const chat = mount();
  chat.beginUserScroll();
  chat.onScrollEndDrag(release(0));
  chat.followToEnd();
  assert.equal(chat.follow.current.pinLatest, true);
  assert.equal(chat.calls.length, 1);
});

test('upward fling near bottom remains unpinned through its momentum', () => {
  const chat = mount();
  chat.beginUserScroll();
  chat.onScrollEndDrag(release(20, -1, -400));
  chat.onScrollMetrics(400);
  chat.followToEnd();
  chat.flush();
  chat.onMomentumEnd(600);
  assert.equal(chat.follow.current.pinLatest, false);
  assert.equal(chat.calls.length, 0);
});

test('downward momentum ending at bottom resumes following', () => {
  const chat = mount();
  chat.beginUserScroll();
  chat.onScrollEndDrag(release(100, 1, 100));
  chat.onMomentumEnd(0);
  chat.followToEnd();
  assert.equal(chat.follow.current.pinLatest, true);
  assert.equal(chat.calls.length, 1);
});

test('starting a new reply from history restores following, except during target navigation', () => {
  const chat = mount();
  chat.beginUserScroll();
  chat.events['thread.runStart']();
  assert.equal(chat.follow.current.pinLatest, true);
  assert.equal(chat.calls.length, 1);
  const target = mount(true);
  target.events['thread.runStart']();
  assert.equal(target.follow.current.pinLatest, false);
  assert.equal(target.calls.length, 0);
});
