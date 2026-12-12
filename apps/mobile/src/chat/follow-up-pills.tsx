import { useAui } from "@assistant-ui/react-native";
import type { WorkflowCard } from "@expojet/api-contract";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useChatColors } from "./chat-colors";
import { MAX_FOLLOW_UPS } from "./response-limits";

type FollowUp = NonNullable<WorkflowCard["followUps"]>[number];

export function FollowUpPills({ actions }: { actions: FollowUp[] }) {
  const aui = useAui();
  const colors = useChatColors();
  const visible = actions.slice(0, MAX_FOLLOW_UPS);
  if (!visible.length) return null;

  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
      {visible.map((action) => (
        <Pressable
          key={action.label}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={() => aui.thread.composer().setText(action.prompt)}
          style={({ pressed }) => ({
            paddingHorizontal: 13,
            paddingVertical: 7,
            borderRadius: 18,
            borderCurve: "continuous",
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
            backgroundColor: pressed ? colors.muted : colors.composer,
          })}
        >
          <Text
            style={{
              fontFamily: "DMSans_500Medium",
              fontSize: 13,
              lineHeight: 18,
              letterSpacing: -0.08,
              color: colors.foreground,
            }}
          >
            {action.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}