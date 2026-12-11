import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "../theme/provider";
import { scopeRows, scopeSummary, type LookupScope } from "./lookup-scope-format";

export function LookupScopeDetails({ scopes }: { scopes: LookupScope[] }) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  if (!scopes.length) return null;
  const body = { color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 13, lineHeight: 19 } as const;
  return (
    <View testID="lookup-scope" style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 14, paddingBottom: 12, gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={expanded ? "Hide what was checked" : "Show what was checked"}
        testID="lookup-scope-toggle"
        onPress={() => setExpanded(value => !value)}
        style={{ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}
      >
        <Text style={{ ...body, flex: 1, color: colors.text, fontFamily: "DMSans_600SemiBold" }}>What was checked</Text>
        <Text style={body}>{expanded ? "Hide" : "Details"}</Text>
      </Pressable>
      <Text style={{ ...body, color: colors.text }}>{scopeSummary(scopes)}</Text>
      {expanded ? scopes.map((scope, index) => (
        <View key={scope.id} style={{ gap: 5, paddingTop: 10, borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
          {scopes.length > 1 ? <Text style={{ ...body, color: colors.text, fontFamily: "DMSans_600SemiBold" }}>Check {index + 1}</Text> : null}
          {scopeRows(scope).map(row => (
            <Text selectable key={row.label} style={body}>
              <Text style={{ fontFamily: "DMSans_500Medium" }}>{row.label}: </Text>{row.value}
            </Text>
          ))}
        </View>
      )) : null}
    </View>
  );
}
