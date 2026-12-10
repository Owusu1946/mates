import { Pressable, Text } from "react-native";
import { useTheme } from "../theme/provider";
import { MAX_PREVIEW_ITEMS } from "./response-limits";

export function ShowMoreLink({
  total,
  expanded,
  onToggle,
}: {
  total: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { colors } = useTheme();
  if (total <= MAX_PREVIEW_ITEMS) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      onPress={onToggle}
      hitSlop={6}
      style={{ paddingVertical: 6, alignSelf: "flex-start" }}
    >
      <Text
        style={{
          color: colors.text,
          fontFamily: "DMSans_600SemiBold",
          fontSize: 14,
          lineHeight: 20,
          letterSpacing: -0.1,
        }}
      >
        {expanded ? "Show fewer" : `Show all ${total}`}
      </Text>
    </Pressable>
  );
}