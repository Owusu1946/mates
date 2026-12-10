import { Image } from "expo-image";
import { useEffect } from "react";
import { Platform, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  useReducedMotion,
} from "react-native-reanimated";
import { PULL_TO_REFRESH_MASCOT } from "./pull-to-refresh-asset";

const SIZE = 52;
const SLOT = 72;

export function RefreshMascot({ pull, refreshing }: { pull: number; refreshing: boolean }) {
  const reducedMotion = useReducedMotion();
  const spin = useSharedValue(0);
  const ios = Platform.OS === "ios";
  const active = ios && (pull > 6 || refreshing);

  useEffect(() => {
    if (!ios || reducedMotion) return;
    if (refreshing) {
      spin.value = withRepeat(withTiming(360, { duration: 900, easing: Easing.linear }), -1, false);
      return () => cancelAnimation(spin);
    }
    cancelAnimation(spin);
    spin.value = 0;
  }, [ios, reducedMotion, refreshing, spin]);

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));

  if (!active) return null;

  const progress = Math.min(pull / 64, 1);
  const scale = refreshing ? 1 : 0.62 + 0.38 * progress;
  const opacity = refreshing ? 1 : Math.min(pull / 36, 1);

  return (
    <View
      style={{
        height: SLOT,
        alignItems: "center",
        justifyContent: "center",
      }}
      pointerEvents="none"
    >
      <Animated.View style={spinStyle}>
        <Image
          source={PULL_TO_REFRESH_MASCOT}
          accessibilityLabel={refreshing ? "Refreshing" : "Pull to refresh"}
          style={{ width: SIZE, height: SIZE, opacity, transform: [{ scale }] }}
          contentFit="contain"
        />
      </Animated.View>
    </View>
  );
}