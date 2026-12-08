import { useEffect } from "react";
import { Text, View, type TextStyle } from "react-native";
import Animated, { cancelAnimation, Easing, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import { useTheme } from "../theme/provider";

const BAND = 5;

export type ShimmerPalette = [string, string] | [string, string, string];

export function useMetalPalette(): ShimmerPalette {
  const { isDark } = useTheme();
  return isDark ? ["#8b8b94", "#d4d4d8", "#f8fafc"] : ["#8b8b94", "#3f3f46", "#c8cdd6"];
}

function Letter({ char, index, total, progress, palette, style }: { char: string; index: number; total: number; progress: SharedValue<number>; palette: ShimmerPalette; style: TextStyle | TextStyle[] }) {
  const animated = useAnimatedStyle(() => {
    const centre = progress.value * (total + BAND * 2) - BAND;
    const near = Math.max(0, 1 - Math.abs(index - centre) / BAND);
    const t = near * near * (3 - 2 * near);
    return palette.length === 3
      ? { color: interpolateColor(t, [0, 0.55, 1], palette) }
      : { color: interpolateColor(t, [0, 1], palette) };
  });
  return <Animated.Text style={[style, animated]}>{char}</Animated.Text>;
}

export function ShimmerLetters({ text, progress, palette, style, maxChars = 60 }: { text: string; progress: SharedValue<number>; palette: ShimmerPalette; style: TextStyle | TextStyle[]; maxChars?: number }) {
  const shown = [...text].length > maxChars ? `${[...text].slice(0, maxChars - 1).join("").trimEnd()}…` : text;
  const letters = [...shown];
  return (
    <View accessible={false} style={{ flexDirection: "row", flexShrink: 1, overflow: "hidden", paddingRight: 2 }}>
      {letters.map((char, i) => (
        <Letter key={i} char={char} index={i} total={letters.length} progress={progress} palette={palette} style={style} />
      ))}
    </View>
  );
}

export function useShimmerLoop(active: boolean, { sweepMs = 1500, restMs = 450 } = {}) {
  const progress = useSharedValue(0);
  useEffect(() => {
    if (!active) {
      cancelAnimation(progress);
      progress.value = 0;
      return;
    }
    progress.value = withRepeat(withSequence(withTiming(1, { duration: sweepMs, easing: Easing.inOut(Easing.cubic) }), withDelay(restMs, withTiming(0, { duration: 0 }))), -1, false);
    return () => cancelAnimation(progress);
  }, [active, progress, sweepMs, restMs]);
  return progress;
}

export function ShimmerText({ text, active, style, maxChars }: { text: string; active: boolean; style: TextStyle; maxChars?: number }) {
  const reduced = useReducedMotion();
  const palette = useMetalPalette();
  const moving = active && !reduced;
  const progress = useShimmerLoop(moving);
  if (!moving) return <Text numberOfLines={1} style={[style, { color: palette[0], flexShrink: 1 }]}>{text}</Text>;
  return <ShimmerLetters key={text} text={text} progress={progress} palette={palette} style={style} maxChars={maxChars} />;
}
