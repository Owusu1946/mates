import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatScrollController } from './chat-scroll-controller.ts';

function mount(hasHistoryTarget = false) {
  const calls = [];
  const frames = new Map();
  const timers = new Map();
  let now = 1000;
  let id = 0;
  let pinned = !hasHistoryTarget;
  let clearedTargets = 0;
  const controller = createChatScrollController({
    hasHistoryTarget,
    shouldAnimate: () => false,
    scrollToEnd: animated => calls.push({ command: 'end', animated }),
    scrollToIndex: index => calls.push({ command: 'index', index }),
    scrollToOffset: offset => calls.push({ command: 'offset', offset }),
    clearHistoryTarget: () => { clearedTargets++; },
    onPinnedChange: value => { pinned = value; },
    onAwayChange: () => {},
    clock: {
      now: () => now,
      requestAnimationFrame: callback => { frames.set(++id, callback); return id; },
      cancelAnimationFrame: handle => frames.delete(handle),
      setTimeout: (callback, delay) => { timers.set(++id, { at: now + delay, callback }); return id; },
      clearTimeout: handle => timers.delete(handle),
    },
  });
  return {
    ...controller,
    calls,
    get pinned() { return pinned; },
    get clearedTargets() { return clearedTargets; },
    get pendingTimers() { return timers.size; },
    flush: () => {
      for (const [handle, callback] of frames) { frames.delete(handle); callback(); }
    },
    advance: duration => {
      now += duration;
      for (const [handle, timer] of timers) {
        if (timer.at <= now) { timers.delete(handle); timer.callback(); }
      }
    },
  };
}
const release = (distance, velocity = 0, remainingDistance = 0) => ({ nativeEvent: {
  contentSize: { height: 2000 }, layoutMeasurement: { height: 600 },
  contentOffset: { y: 1400 - distance }, velocity: { y: velocity },
  targetContentOffset: { y: 1400 - distance + remainingDistance },
} });

test('notification navigation survives content growth, recovery and programmatic momentum-end', () => {
  const chat = mount(true);
  chat.resetThread(true);
  chat.navigateToHistory({
    key: 'message:target', index: 12, loading: false, known: true,
    hasMore: true, messageCount: 20, enableHistory: () => {}, loadMore: undefined,
  });
  chat.onScroll(release(900));
  chat.onMomentumScrollEnd(release(20));
  chat.flush();
  chat.advance(80);
  assert.deepEqual(chat.calls, [{ command: 'index', index: 12 }]);
  assert.equal(chat.clearedTargets, 1);
  chat.setHistoryTarget(false);
  chat.contentChanged();
  chat.onScroll(release(900));
  chat.flush();
  assert.equal(chat.pinned, false);
  assert.equal(chat.calls.length, 1);
});

test('a notification arriving in the current chat cancels queued recovery', () => {
  const chat = mount();
  chat.onScroll(release(900));
  chat.setHistoryTarget(true);
  chat.flush();
  chat.setHistoryTarget(false);
  chat.contentChanged();
  assert.equal(chat.calls.length, 0);
  chat.onScrollToIndexFailed({ index: 12, averageItemLength: 50 });
  assert.deepEqual(chat.calls, [{ command: 'offset', offset: 600 }]);
  chat.dispose();
  chat.advance(250);
  assert.equal(chat.calls.length, 1);
  assert.equal(chat.pendingTimers, 0);
});

test('slow drag released at bottom resumes following without any momentum-end event', () => {
  const chat = mount();
  chat.beginUserScroll();
  chat.onScrollEndDrag(release(0));
  chat.contentChanged();
  assert.equal(chat.pinned, true);
  assert.equal(chat.calls.length, 1);
});

test('upward fling near bottom remains unpinned through its momentum', () => {
  const chat = mount();
  chat.beginUserScroll();
  chat.onScrollEndDrag(release(20, -1, -400));
  chat.onScroll(release(400));
  chat.contentChanged();
  chat.flush();
  chat.onMomentumScrollEnd(release(600));
  assert.equal(chat.pinned, false);
  assert.equal(chat.calls.length, 0);
});

test('downward momentum ending at bottom resumes following', () => {
  const chat = mount();
  chat.beginUserScroll();
  chat.onScrollEndDrag(release(100, 1, 100));
  chat.onMomentumScrollEnd(release(0));
  chat.contentChanged();
  assert.equal(chat.pinned, true);
  assert.equal(chat.calls.length, 1);
});

test('starting a new reply from history restores following, except during target navigation', () => {
  const chat = mount();
  chat.beginUserScroll();
  chat.onRunStart();
  assert.equal(chat.pinned, true);
  assert.equal(chat.calls.length, 1);
  chat.beginUserScroll();
  chat.advance(450);
  assert.equal(chat.calls.length, 1);
  chat.resetThread(false);
  chat.initializeThread('next-thread', 20, false, false);
  assert.equal(chat.pendingTimers, 3);
  chat.resetThread(true);
  chat.advance(420);
  assert.equal(chat.calls.length, 1);
  assert.equal(chat.pendingTimers, 0);
  const target = mount(true);
  target.onRunStart();
  assert.equal(target.pinned, false);
  assert.equal(target.calls.length, 0);
});
