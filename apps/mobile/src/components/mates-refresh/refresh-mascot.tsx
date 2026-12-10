import { Image } from "expo-image";
import { useEffect } from "react";
import { Platform } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  useReducedMotion,
} from "react-native-reanimated";
import { PULL_TO_REFRESH_MASCOT } from "./pull-to-refresh-asset";

const SIZE = 52;
const SLOT = 72;
const PULL_FULL = 64;

export function RefreshMascot({
  scrollY,
  refreshing,
}: {
  scrollY: SharedValue<number>;
  refreshing: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const spin = useSharedValue(0);
  const refreshingSv = useSharedValue(refreshing);
  const ios = Platform.OS === "ios";

  useEffect(() => {
    refreshingSv.value = refreshing;
  }, [refreshing, refreshingSv]);

  useEffect(() => {
    if (!ios || reducedMotion) return;
    if (refreshing) {
      spin.value = withRepeat(
        withTiming(360, { duration: 1000, easing: Easing.linear }),
        -1,
        false,
      );
      return () => cancelAnimation(spin);
    }
    cancelAnimation(spin);
    spin.value = withTiming(0, { duration: 120 });
  }, [ios, reducedMotion, refreshing, spin]);

  const slotStyle = useAnimatedStyle(() => {
    if (!ios) return { height: 0, opacity: 0 };
    const pull = scrollY.value < 0 ? -scrollY.value : 0;
    const active = pull > 1 || refreshingSv.value;
    const progress = Math.min(pull / PULL_FULL, 1);
    const height = refreshingSv.value ? SLOT : progress * SLOT;
    const opacity = refreshingSv.value ? 1 : Math.min(pull / 32, 1);
    return {
      height: active ? height : 0,
      opacity: active ? opacity : 0,
    };
  });

  const mascotStyle = useAnimatedStyle(() => {
    const pull = scrollY.value < 0 ? -scrollY.value : 0;
    const progress = Math.min(pull / PULL_FULL, 1);
    const scale = refreshingSv.value ? 1 : 0.58 + 0.42 * progress;
    const translateY = refreshingSv.value ? 0 : Math.max(0, (SLOT - pull) * 0.35);
    return {
      transform: [{ translateY }, { scale }, { rotate: `${spin.value}deg` }],
    };
  });

  if (!ios) return null;

  return (
    <Animated.View
      style={[{ alignItems: "center", justifyContent: "flex-end", overflow: "hidden" }, slotStyle]}
      pointerEvents="none"
    >
      <Animated.View style={mascotStyle}>
        <Image
          source={PULL_TO_REFRESH_MASCOT}
          accessibilityLabel={refreshing ? "Refreshing" : "Pull to refresh"}
          style={{ width: SIZE, height: SIZE }}
          contentFit="contain"
        />
      </Animated.View>
    </Animated.View>
  );
}