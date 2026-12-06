import type { WorkflowCard } from "@expojet/api-contract";
import { Link } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { AppLogo } from "../connections/app-connection";
import { useTheme } from "../theme/provider";

/** Recovery choices contain only a saved checkpoint ID; provider arguments stay on the server. */
export function ProviderRecoveryCard({ state, busy, onChoose }: {
  state: WorkflowCard;
  busy: boolean;
  onChoose(choice: string): void;
}) {
  const { isDark } = useTheme();
  const [now, setNow] = useState(Date.now);
  const recovery = state.recovery;
  const retryAt = recovery?.retryAt ? Date.parse(recovery.retryAt) : 0;
  useEffect(() => {
    if (!retryAt || retryAt <= Date.now()) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= retryAt) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);
  if (!recovery) return null;
  const foreground = isDark ? "#fafafa" : "#18181b";
  const muted = isDark ? "#a1a1aa" : "#71717a";
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const disabled = busy || !state.resumeRunId || state.phase !== "waiting";
  const button = (label: string, choice: "retry" | "skip", unavailable = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || unavailable }}
      disabled={disabled || unavailable}
      testID={`provider-recovery-${choice}`}
      onPress={() => onChoose(`${choice}_provider:${recovery.id}`)}
      style={({ pressed }) => ({
        minHeight: 44, paddingHorizontal: 14, justifyContent: "center", borderRadius: 14,
        backgroundColor: isDark ? "#303034" : "#eeeeF0",
        opacity: disabled || unavailable ? 0.45 : pressed ? 0.65 : 1,
      })}
    >
      <Text style={{ color: foreground, fontFamily: "DMSans_600SemiBold", fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View testID="provider-recovery-card" style={{ marginVertical: 12, padding: 16, gap: 12, borderRadius: 20, backgroundColor: isDark ? "#232326" : "#fafafa", borderWidth: 1, borderColor: isDark ? "#353538" : "#e9e9ec" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        {state.name ? <AppLogo name={state.name} logo={state.logo} /> : null}
        <Text accessibilityRole="header" style={{ flex: 1, color: foreground, fontFamily: "DMSans_600SemiBold", fontSize: 16 }}>{state.label}</Text>
      </View>
      <Text selectable style={{ color: muted, fontFamily: "DMSans_400Regular", fontSize: 14, lineHeight: 21 }}>{state.detail}</Text>
      {recovery.partial ? <Text style={{ color: muted, fontFamily: "DMSans_400Regular", fontSize: 13 }}>Completed steps are kept. Only failed lookups will be retried.</Text> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {recovery.retryable ? button(remaining ? `Retry in ${remaining}s` : "Retry failed lookup", "retry", remaining > 0) : null}
        {button(recovery.partial ? "Use available results" : "Continue without this step", "skip")}
      </View>
      {recovery.connectionRequired ? (
        <Link href="/connections" asChild>
          <Pressable accessibilityRole="link" disabled={busy} style={{ minHeight: 44, justifyContent: "center" }}>
            <Text style={{ color: foreground, fontFamily: "DMSans_500Medium", fontSize: 14 }}>Manage connection</Text>
          </Pressable>
        </Link>
      ) : null}
    </View>
  );
}
