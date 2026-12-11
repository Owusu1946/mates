import { useMemo, type ReactElement } from "react";
import { useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";
import { usePullToRefresh } from "../../hooks/use-pull-to-refresh";
import { pullDistanceFromScroll } from "./pull-distance";
import { MatesRefreshControl } from "./mates-refresh-control";
import { RefreshMascot } from "./refresh-mascot";

export function useMatesRefresh(refresh: () => Promise<unknown>) {
  const pull = usePullToRefresh(refresh);
  const pullPx = useSharedValue(0);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      pullPx.value = pullDistanceFromScroll(event.contentOffset.y, event.contentInset.top);
    },
  });

  const refreshControl = useMemo(
    () => <MatesRefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />,
    [pull.onRefresh, pull.refreshing],
  );

  const RefreshHeader = useMemo(
    () => <RefreshMascot pullPx={pullPx} refreshing={pull.refreshing} />,
    [pull.refreshing, pullPx],
  );

  return {
    refreshing: pull.refreshing,
    onRefresh: pull.onRefresh,
    refreshControl,
    RefreshHeader,
    scrollHandler,
    scrollEventThrottle: 16 as const,
  };
}

export type MatesRefreshBindings = Pick<
  ReturnType<typeof useMatesRefresh>,
  "refreshControl" | "RefreshHeader" | "scrollHandler" | "scrollEventThrottle"
>;