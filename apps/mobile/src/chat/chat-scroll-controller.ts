import {
  createScrollFollowState,
  hasScrollMomentum,
  onScrollSettled,
  onScrollToLatestTap,
  onUserBeginScroll,
  shouldFollowToEnd,
  shouldRecoverPinnedScroll,
  shouldShowScrollToLatest,
} from "./chat-scroll-follow.ts";

type ScrollEvent = {
  nativeEvent: {
    contentOffset: { y: number };
    contentSize: { height: number };
    layoutMeasurement: { height: number };
    velocity?: { y: number };
    targetContentOffset?: { y: number };
  };
};

type ScrollClock = {
  now: () => number;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  requestAnimationFrame: (callback: () => void) => number;
  cancelAnimationFrame: (handle: number) => void;
};

type HistoryTarget = {
  key: string | undefined;
  index: number | null;
  loading: boolean;
  known: boolean;
  hasMore: boolean;
  messageCount: number;
  enableHistory: () => void;
  loadMore: (() => void) | undefined;
};

const distanceFromBottom = ({ nativeEvent }: ScrollEvent) =>
  nativeEvent.contentSize.height - nativeEvent.contentOffset.y - nativeEvent.layoutMeasurement.height;

export function createChatScrollController(options: {
  hasHistoryTarget: boolean;
  shouldAnimate: () => boolean;
  scrollToEnd: (animated: boolean) => void;
  scrollToIndex: (index: number) => void;
  scrollToOffset: (offset: number) => void;
  clearHistoryTarget: () => void;
  onPinnedChange: (pinned: boolean) => void;
  onAwayChange: (away: boolean) => void;
  clock?: ScrollClock;
}) {
  const clock = options.clock ?? {
    now: Date.now,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (callback: () => void) => requestAnimationFrame(callback),
    cancelAnimationFrame: (handle: number) => cancelAnimationFrame(handle),
  };
  let targetPending = options.hasHistoryTarget;
  let follow = createScrollFollowState(clock.now(), 5000, targetPending);
  let userScrolling = false;
  let recoveryFrame: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let historyTimer: ReturnType<typeof setTimeout> | null = null;
  let indexTimer: ReturnType<typeof setTimeout> | null = null;
  let initialTimers: ReturnType<typeof setTimeout>[] = [];
  let initialScrollThread: string | null = null;
  let lastTargetPage: { key: string; messageCount: number } | null = null;

  function clearFollowTimers() {
    if (settleTimer !== null) clock.clearTimeout(settleTimer);
    settleTimer = null;
    if (recoveryFrame !== null) clock.cancelAnimationFrame(recoveryFrame);
    recoveryFrame = null;
  }

  function clearInitialTimers() {
    initialTimers.forEach(clock.clearTimeout);
    initialTimers = [];
  }

  function clearHistoryTimer() {
    if (historyTimer !== null) clock.clearTimeout(historyTimer);
    historyTimer = null;
  }

  function clearIndexTimer() {
    if (indexTimer !== null) clock.clearTimeout(indexTimer);
    indexTimer = null;
  }

  function contentChanged() {
    if (!targetPending && shouldFollowToEnd(follow, clock.now())) options.scrollToEnd(false);
  }

  function scrollToLatest() {
    clearFollowTimers();
    userScrolling = false;
    follow = onScrollToLatestTap(follow, clock.now());
    options.onPinnedChange(true);
    options.scrollToEnd(options.shouldAnimate());
    settleTimer = clock.setTimeout(() => {
      settleTimer = null;
      contentChanged();
    }, 450);
  }

  function stopFollowing() {
    clearFollowTimers();
    follow = onUserBeginScroll(follow);
    options.onPinnedChange(false);
  }

  function onMomentumEnd(distance: number) {
    if (!userScrolling || targetPending) return;
    userScrolling = false;
    follow = onScrollSettled(distance, follow);
    options.onPinnedChange(follow.pinLatest);
  }

  function dispose() {
    clearFollowTimers();
    clearInitialTimers();
    clearHistoryTimer();
    clearIndexTimer();
  }

  return {
    contentChanged,
    scrollToLatest,
    setHistoryTarget(pending: boolean) {
      targetPending = pending;
      if (pending) {
        userScrolling = false;
        stopFollowing();
      }
    },
    resetThread(hasHistoryTarget: boolean) {
      dispose();
      targetPending = hasHistoryTarget;
      userScrolling = false;
      follow = createScrollFollowState(clock.now(), 5000, targetPending);
      options.onPinnedChange(follow.pinLatest);
      options.onAwayChange(false);
      initialScrollThread = null;
      lastTargetPage = null;
    },
    onRunStart() {
      if (!targetPending) scrollToLatest();
    },
    beginUserScroll() {
      userScrolling = true;
      stopFollowing();
    },
    onScroll(event: ScrollEvent) {
      const distance = distanceFromBottom(event);
      if (!targetPending && recoveryFrame === null && shouldRecoverPinnedScroll(follow.pinLatest, distance)) {
        recoveryFrame = clock.requestAnimationFrame(() => {
          recoveryFrame = null;
          contentChanged();
        });
      }
      options.onAwayChange(shouldShowScrollToLatest(distance));
    },
    onMomentumScrollEnd(event: ScrollEvent) {
      onMomentumEnd(distanceFromBottom(event));
    },
    onScrollEndDrag(event: ScrollEvent) {
      const { velocity, targetContentOffset, contentOffset } = event.nativeEvent;
      if (!hasScrollMomentum(velocity?.y, targetContentOffset ? targetContentOffset.y - contentOffset.y : 0))
        onMomentumEnd(distanceFromBottom(event));
    },
    initializeThread(threadId: string | null | undefined, messageCount: number, loading: boolean, hasTarget: boolean) {
      if (threadId && messageCount && !loading && !hasTarget && initialScrollThread !== threadId) {
        initialScrollThread = threadId;
        initialTimers = [0, 120, 420].map((delay) => clock.setTimeout(contentChanged, delay));
      }
      return clearInitialTimers;
    },
    navigateToHistory(target: HistoryTarget) {
      clearHistoryTimer();
      if (!target.key || target.loading || !target.known) return clearHistoryTimer;
      if (lastTargetPage?.key !== target.key) lastTargetPage = null;
      if (target.index !== null) {
        const index = target.index;
        historyTimer = clock.setTimeout(() => {
          historyTimer = null;
          options.scrollToIndex(index);
          options.clearHistoryTarget();
        }, 80);
      } else if (target.hasMore) {
        if (!target.loadMore) target.enableHistory();
        else if (lastTargetPage?.messageCount === target.messageCount) {
          historyTimer = clock.setTimeout(() => {
            historyTimer = null;
            options.clearHistoryTarget();
            options.scrollToEnd(true);
          }, 300);
        } else {
          lastTargetPage = { key: target.key, messageCount: target.messageCount };
          target.enableHistory();
          target.loadMore();
        }
      } else {
        options.clearHistoryTarget();
        options.scrollToEnd(true);
      }
      return clearHistoryTimer;
    },
    onScrollToIndexFailed({ index, averageItemLength }: { index: number; averageItemLength: number }) {
      clearIndexTimer();
      options.scrollToOffset(index * averageItemLength);
      indexTimer = clock.setTimeout(() => {
        indexTimer = null;
        options.scrollToIndex(index);
      }, 250);
    },
    dispose,
  };
}

export type ChatScrollController = ReturnType<typeof createChatScrollController>;
