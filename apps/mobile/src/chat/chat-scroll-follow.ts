/** Distance from the bottom before the “scroll to latest” affordance appears. */
export const AWAY_FROM_BOTTOM = 280;

/** Within this distance we treat the reader as pinned to the latest message. */
export const BOTTOM_TOLERANCE = 48;

export type ScrollFollowState = {
  pinLatest: boolean;
  settleUntil: number;
  initialSettleUntil: number;
};

export function createScrollFollowState(now: number, initialSettleMs = 5000, hasHistoryTarget = false): ScrollFollowState {
  return { pinLatest: !hasHistoryTarget, settleUntil: 0, initialSettleUntil: hasHistoryTarget ? 0 : now + initialSettleMs };
}

export function shouldFollowToEnd(state: ScrollFollowState, now: number) {
  return state.pinLatest || now < state.settleUntil || now < state.initialSettleUntil;
}

export function onUserBeginScroll(state: ScrollFollowState): ScrollFollowState {
  return { ...state, pinLatest: false, settleUntil: 0, initialSettleUntil: 0 };
}

export function onScrollToLatestTap(state: ScrollFollowState, now: number, settleMs = 1500): ScrollFollowState {
  return { ...state, pinLatest: true, settleUntil: now + settleMs };
}

export function onScrollSettled(distFromBottom: number, state: ScrollFollowState): ScrollFollowState {
  if (distFromBottom <= BOTTOM_TOLERANCE) return { ...state, pinLatest: true };
  return state;
}

export function shouldShowScrollToLatest(distFromBottom: number) {
  return distFromBottom > AWAY_FROM_BOTTOM;
}

/** Layout moved the viewport away while still pinned — nudge back instead of treating it as “away”. */
export function shouldRecoverPinnedScroll(pinLatest: boolean, distFromBottom: number) {
  return pinLatest && distFromBottom > BOTTOM_TOLERANCE;
}

/** Wait for momentum-end when a released drag is still travelling. */
export function hasScrollMomentum(velocity = 0, remainingDistance = 0) {
  return Math.abs(velocity) > 0.01 || Math.abs(remainingDistance) > 1;
}
