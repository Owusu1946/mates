import { Image } from "expo-image";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import { PULL_TO_REFRESH_MASCOT } from "./pull-to-refresh-asset";
import { useMascotSpin } from "./use-mascot-spin";

type MatesLoadingMascotProps = {
  size?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

/** Centered spinning mascot for list empty states, footers, and other inline loading. */
export function MatesLoadingMascot({
  size = 40,
  accessibilityLabel = "Loading",
  style,
}: MatesLoadingMascotProps) {
  const spinStyle = useMascotSpin(true);

  return (
    <View
      style={[{ alignItems: "center", justifyContent: "center" }, style]}
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
    >
      <Animated.View style={spinStyle}>
        <Image
          source={PULL_TO_REFRESH_MASCOT}
          style={{ width: size, height: size }}
          contentFit="contain"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      </Animated.View>
    </View>
  );
}