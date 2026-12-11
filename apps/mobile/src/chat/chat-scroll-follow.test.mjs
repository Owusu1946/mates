import assert from "node:assert/strict";
import test from "node:test";
import {
  AWAY_FROM_BOTTOM,
  BOTTOM_TOLERANCE,
  createScrollFollowState,
  onScrollSettled,
  onScrollToLatestTap,
  onUserBeginScroll,
  shouldFollowToEnd,
  shouldRecoverPinnedScroll,
  shouldShowScrollToLatest,
} from "./chat-scroll-follow.ts";

test("follows content growth while pinned to latest", () => {
  const state = createScrollFollowState(1000, 5000);
  assert.equal(shouldFollowToEnd(state, 1001), true);
  assert.equal(shouldFollowToEnd(state, 7000), true);
});

test("stops following after the user deliberately scrolls", () => {
  let state = createScrollFollowState(1000, 5000);
  state = onUserBeginScroll(state);
  assert.equal(state.pinLatest, false);
  assert.equal(shouldFollowToEnd(state, 2000), false);
});

test("scroll-to-latest tap re-enables follow with a settle window", () => {
  let state = onUserBeginScroll(createScrollFollowState(0, 0));
  state = onScrollToLatestTap(state, 10_000, 1500);
  assert.equal(state.pinLatest, true);
  assert.equal(shouldFollowToEnd(state, 10_500), true);
  assert.equal(shouldFollowToEnd(state, 12_000), true);
});

test("momentum settle near the bottom re-pins", () => {
  const dragged = onUserBeginScroll(createScrollFollowState(0, 0));
  const back = onScrollSettled(BOTTOM_TOLERANCE, dragged);
  assert.equal(back.pinLatest, true);
  const stillUp = onScrollSettled(AWAY_FROM_BOTTOM, dragged);
  assert.equal(stillUp.pinLatest, false);
});

test("recover pinned scroll when layout leaves the viewport behind", () => {
  assert.equal(shouldRecoverPinnedScroll(true, BOTTOM_TOLERANCE + 1), true);
  assert.equal(shouldRecoverPinnedScroll(true, BOTTOM_TOLERANCE), false);
  assert.equal(shouldRecoverPinnedScroll(false, 900), false);
});

test("scroll-to-latest button uses bottom distance only", () => {
  assert.equal(shouldShowScrollToLatest(AWAY_FROM_BOTTOM + 1), true);
  assert.equal(shouldShowScrollToLatest(AWAY_FROM_BOTTOM), false);
});

test("opening a notification target does not follow new content or recover to latest", () => {
  const state = createScrollFollowState(1000, 5000, true);
  assert.equal(shouldFollowToEnd(state, 1001), false);
  assert.equal(shouldRecoverPinnedScroll(state.pinLatest, 900), false);
});
