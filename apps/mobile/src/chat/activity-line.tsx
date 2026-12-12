import { useReplyMate } from "./use-reply-mate";
import type { WorkflowCard } from "@expojet/api-contract";
import { useEffect, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import { activityDuration, activityElapsed, mateActivityHeadline, activityStatus, type ActivityMessageStatus } from "./activity-model";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { ChatIcon } from "./chat-icon";
import { MateAvatar } from "../mates/mate-avatar";

function Dot({ index, color }: { index: number; color: string }) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0.35);
  useEffect(() => {
    cancelAnimation(opacity);
    opacity.set(reduced ? 0.6 : 0.35);
    if (reduced) return;
    opacity.set(withDelay(index * 160, withRepeat(withSequence(withTiming(1, { duration: 360 }), withTiming(0.35, { duration: 360 })), -1)));
    return () => cancelAnimation(opacity);
  }, [index, opacity, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return <Animated.View style={[{ width: 5, height: 5, borderRadius: 3, backgroundColor: color }, style]} />;
}

export function WorkingDots({ color }: { color: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 3 }}>
      {[0, 1, 2].map((i) => <Dot key={i} index={i} color={color} />)}
    </View>
  );
}

export function ActivityLine({ state, messageRunning, messageStatus, isDark }: { state: WorkflowCard; messageRunning: boolean; messageStatus?: ActivityMessageStatus; isDark: boolean }) {
  const { mate, mateName } = useReplyMate();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now);
  const status = activityStatus(state, messageRunning, messageStatus);
  const ticking = (status === "running" || status === "queued") && Number.isFinite(Date.parse(state.startedAt ?? ""));
  useEffect(() => {
    if (!ticking) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const sync = (appState: string) => {
      clearInterval(timer);
      setNow(Date.now());
      if (appState === "active") timer = setInterval(() => setNow(Date.now()), 1000);
    };
    sync(AppState.currentState ?? "active");
    const subscription = AppState.addEventListener("change", sync);
    return () => { clearInterval(timer); subscription.remove(); };
  }, [ticking, state.startedAt]);

  const muted = isDark ? "#a1a1aa" : "#71717a";
  const foreground = isDark ? "#fafafa" : "#18181b";
  const warning = isDark ? "#fda4af" : "#be123c";
  const steps = state.activity ?? [];
  const label = mateActivityHeadline({ mateName, card: state, status });
  const elapsed = activityElapsed(state, status, now);
  const detail = status === "unknown" ? "Reopen this chat to refresh the saved status. Work may still be running." : status === "stopping" ? "Waiting for the server to confirm cancellation." : state.detail;
  const hasDetails = steps.length > 0 || !!detail;
  const live = status === "queued" || status === "running";
  const stepLabels = { observed: "Reported", running: "In progress", done: "Completed", waiting: "Waiting", error: "Failed", cancelled: "Stopped" };
  return (
    <View testID="chat-activity" style={{ paddingVertical: 4, gap: 6 }}>
      <Pressable
        testID="chat-activity-toggle"
        accessibilityRole={hasDetails ? "button" : undefined}
        accessibilityLabel={`${label}${hasDetails ? ". Activity details" : ""}`}
        accessibilityHint={[elapsed !== null ? `${activityDuration(elapsed)} elapsed` : "", hasDetails ? "Shows the stages reported by your mate" : ""].filter(Boolean).join(". ") || undefined}
        accessibilityLiveRegion="polite"
        accessibilityState={hasDetails ? { expanded: open } : undefined}
        disabled={!hasDetails}
        onPress={() => setOpen(value => !value)}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingVertical: 8 }}
      >
        <MateAvatar gradient={mate?.gradient} shape={mate?.shape} size={22} still />
        <Text accessible={false} importantForAccessibility="no" style={{ flexShrink: 1, fontFamily: "DMSans_500Medium", fontSize: 14, lineHeight: 20, color: status === "failed" ? warning : muted }}>{label}</Text>
        {elapsed !== null && <Text accessible={false} importantForAccessibility="no" style={{ fontFamily: "DMSans_400Regular", fontSize: 12, color: muted, fontVariant: ["tabular-nums"] }}>{activityDuration(elapsed)}</Text>}
        {live && <View accessible={false} importantForAccessibility="no-hide-descendants"><WorkingDots color={muted} /></View>}
        {hasDetails && <View accessible={false} style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}><ChatIcon name="next" color={muted} size={14} /></View>}
      </Pressable>
      {open && hasDetails && (
        <View testID="chat-activity-timeline" style={{ gap: 12, paddingLeft: 4, paddingBottom: 8 }}>
          {steps.map((step, index) => (
            <View key={`${step.label}-${index}`} accessible accessibilityLabel={`${step.label}. ${stepLabels[step.state]}`} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <View style={{ paddingTop: 3 }}><ChatIcon name={step.state === "done" ? "check" : step.state === "error" || step.state === "cancelled" ? "stop" : "clock"} color={step.state === "error" ? warning : muted} size={13} /></View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: "DMSans_400Regular", fontSize: 14, lineHeight: 20, color: foreground }}>{step.label}</Text>
                <Text style={{ fontFamily: "DMSans_400Regular", fontSize: 12, lineHeight: 17, color: muted }}>{stepLabels[step.state]}</Text>
              </View>
            </View>
          ))}
          {!!detail && <Text style={{ fontFamily: "DMSans_400Regular", fontSize: 13, lineHeight: 19, color: muted }}>{detail}</Text>}
        </View>
      )}
    </View>
  );
}
