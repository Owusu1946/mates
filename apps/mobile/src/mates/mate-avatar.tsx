import { useIsFocused } from "expo-router";
import { View } from "react-native";
import { PolygonAvatar } from "../components/polygon-avatar/polygon-avatar";
import { shapeOf, type PolygonState } from "../components/polygon-avatar/polygon-avatar-core";
import { DEFAULT_GRADIENT, type Gradient } from "./data";

export function MateAvatar({ gradient, shape, size, still = false, state = "idle" }: { gradient?: Gradient; shape?: string; size: number; still?: boolean; state?: PolygonState }) {
  const focused = useIsFocused();
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <PolygonAvatar state={state} size={size} gradient={gradient ?? DEFAULT_GRADIENT} shape={shapeOf(shape)} paused={still || !focused} frameRate={size >= 120 ? 60 : 30} title={null} />
    </View>
  );
}

export function GroupAvatar({ gradients, shapes = [], size }: { gradients: Gradient[]; shapes?: (string | undefined)[]; size: number }) {
  const shown = gradients.slice(0, 3);
  if (shown.length <= 1) return <MateAvatar gradient={shown[0]} shape={shapes[0]} size={size} still />;
  const small = Math.round(size * 0.62);
  const positions = shown.length === 2 ? [{ left: 0, top: 0 }, { left: size - small, top: size - small }] : [{ left: (size - small) / 2, top: 0 }, { left: 0, top: size - small }, { left: size - small, top: size - small }];
  return (
    <View style={{ width: size, height: size }}>
      {shown.map((gradient, i) => (
        <View key={i} style={{ position: "absolute", ...positions[i] }}>
          <MateAvatar gradient={gradient} shape={shapes[i]} size={small} still />
        </View>
      ))}
    </View>
  );
}
