import { useCallback, useMemo, useState, type ReactElement } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { usePullToRefresh } from "../../hooks/use-pull-to-refresh";
import { MatesRefreshControl } from "./mates-refresh-control";
import { RefreshMascot } from "./refresh-mascot";

export function useMatesRefresh(refresh: () => Promise<unknown>) {
  const pull = usePullToRefresh(refresh);
  const [pullDistance, setPullDistance] = useState(0);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    setPullDistance(y < 0 ? -y : 0);
  }, []);

  const refreshControl = useMemo(
    () => <MatesRefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />,
    [pull.onRefresh, pull.refreshing],
  );

  const RefreshHeader = useMemo(
    () => <RefreshMascot pull={pullDistance} refreshing={pull.refreshing} />,
    [pullDistance, pull.refreshing],
  );

  return {
    refreshing: pull.refreshing,
    onRefresh: pull.onRefresh,
    refreshControl,
    RefreshHeader,
    onScroll,
    scrollEventThrottle: 16 as const,
  };
}

export type MatesRefreshBindings = {
  refreshControl: ReactElement;
  RefreshHeader: ReactElement;
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  scrollEventThrottle: 16;
};