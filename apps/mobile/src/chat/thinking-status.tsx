import { mateActivityHeadline } from "./activity-model";
import { Text, View } from "react-native";
import type { Gradient } from "../mates/data";
import { MateAvatar } from "../mates/mate-avatar";

export function ThinkingStatus({ mateName, gradient, shape, mutedColor }: { mateName: string; gradient?: Gradient; shape?: string; mutedColor: string }) {
  const label = mateActivityHeadline({ mateName });
  return (
    <View accessible accessibilityLiveRegion="polite" accessibilityLabel={label} style={{ flexDirection: "row", alignItems: "center", gap: 9, paddingTop: 7, paddingBottom: 8 }}>
      <MateAvatar gradient={gradient} shape={shape} size={22} still />
      <Text accessible={false} importantForAccessibility="no" style={{ color: mutedColor, fontFamily: "DMSans_500Medium", fontSize: 14 }}>{label}</Text>
    </View>
  );
}
