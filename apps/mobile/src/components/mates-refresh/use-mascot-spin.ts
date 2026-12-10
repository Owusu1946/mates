import { useEffect } from "react";
import {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  useReducedMotion,
} from "react-native-reanimated";

export function useMascotSpin(spinning: boolean) {
  const reducedMotion = useReducedMotion();
  const spin = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) return;
    if (spinning) {
      spin.value = withRepeat(
        withTiming(360, { duration: 1000, easing: Easing.linear }),
        -1,
        false,
      );
      return () => cancelAnimation(spin);
    }
    cancelAnimation(spin);
    spin.value = 0;
  }, [reducedMotion, spinning, spin]);

  return useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));
}