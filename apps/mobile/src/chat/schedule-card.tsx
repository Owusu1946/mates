import { useAuth } from "@clerk/expo";
import type { WorkflowCard } from "@expojet/api-contract";
import { useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import { haptic } from "../haptics";
import { useMateName } from "../mates/data";
import { scheduleText, untilText, useRoutines, type Routine, type RoutineSpec } from "../routines/model";
import { useTheme } from "../theme/provider";
import { runRequest } from "./background-chat";
import { ChatIcon } from "./chat-icon";

type Action = "confirm" | "pause" | "resume" | "cancel";

const font = { regular: "DMSans_400Regular", medium: "DMSans_500Medium", semibold: "DMSans_600SemiBold" };

/** useRoutines returns an array; older chat cache entries stored `{ routines }` under the same query key. */
function routinesFromCache(data: unknown): Routine[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object" && Array.isArray((data as { routines?: unknown }).routines)) {
    return (data as { routines: Routine[] }).routines;
  }
  return [];
}

function asSpec(value: WorkflowCard["routineSpec"]): RoutineSpec | null {
  if (!value || typeof value !== "object") return null;
  const spec = value as Partial<RoutineSpec>;
  if (spec.frequency !== "once" && spec.frequency !== "daily" && spec.frequency !== "weekly") return null;
  if (typeof spec.time !== "string" || typeof spec.timezone !== "string") return null;
  return {
    title: typeof spec.title === "string" ? spec.title : "",
    prompt: typeof spec.prompt === "string" ? spec.prompt : "",
    frequency: spec.frequency,
    timezone: spec.timezone,
    time: spec.time,
    weekday: typeof spec.weekday === "number" ? spec.weekday : null,
    onceAt: typeof spec.onceAt === "string" ? spec.onceAt : null,
  };
}

export function ScheduleCard({ state }: { state: WorkflowCard }) {
  const { colors } = useTheme();
  const { getToken } = useAuth();
  const mateName = useMateName();
  const schedules = useRoutines();
  const routine = routinesFromCache(schedules.data).find((item) => item.id === state.routineId);
  const status = routine?.status ?? (state.phase === "waiting" ? "draft" : "active");
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const spec = asSpec(routine?.spec ?? state.routineSpec);
  const nextRunAt = routine?.nextRunAt ?? state.nextRunAt ?? null;
  const cadence = spec ? scheduleText(spec) : null;
  const soon = status === "active" ? untilText(nextRunAt) : null;
  const ended = status === "cancelled" || status === "finished";
  const line =
    status === "paused"
      ? ["Paused", cadence].filter(Boolean).join(" · ")
      : status === "cancelled"
        ? "Cancelled"
        : status === "finished"
          ? "Done"
          : [cadence, soon].filter(Boolean).join(" · ");

  const control = async (action: Action) => {
    const version = routine?.version ?? state.routineVersion;
    if (!state.routineId || !version) return;
    setBusy(action);
    setError(null);
    try {
      await runRequest(getToken, `schedules/${state.routineId}/control`, { action, version });
      await schedules.refetch();
      haptic.success();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t update this routine. Try again from Tasks.");
      haptic.error();
    } finally {
      setBusy(null);
    }
  };
  const cancel = () =>
    Alert.alert("Cancel this routine?", `${mateName} will stop doing “${state.label}”.`, [
      { text: "Keep it", style: "cancel" },
      { text: "Cancel routine", style: "destructive", onPress: () => void control("cancel") },
    ]);

  const live = status === "active" || status === "paused" || status === "draft";
  return (
    <View testID="schedule-card" style={{ gap: 8, paddingVertical: 6, opacity: ended ? 0.65 : 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, borderCurve: "continuous", alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
          <ChatIcon name="clock" color={ended ? colors.textMuted : colors.text} size={18} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontFamily: font.semibold, fontSize: 16 }}>{state.label}</Text>
          {!!line && <Text numberOfLines={1} style={{ color: colors.textSecondary, fontFamily: font.regular, fontSize: 13 }}>{line}</Text>}
        </View>
      </View>
      {error && <Text style={{ color: colors.error, fontFamily: font.regular, fontSize: 13 }}>{error}</Text>}
      {live && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingLeft: 48 }}>
          {status === "draft" && <Quiet label={busy === "confirm" ? "Confirming…" : "Confirm"} disabled={!!busy} color={colors.text} onPress={() => void control("confirm")} />}
          {status === "active" && <Quiet label={busy === "pause" ? "Pausing…" : "Pause"} disabled={!!busy} color={colors.text} onPress={() => void control("pause")} />}
          {status === "paused" && <Quiet label={busy === "resume" ? "Resuming…" : "Resume"} disabled={!!busy} color={colors.text} onPress={() => void control("resume")} />}
          <Quiet label={busy === "cancel" ? "Cancelling…" : "Cancel"} disabled={!!busy} color={colors.textMuted} onPress={cancel} />
        </View>
      )}
    </View>
  );
}

function Quiet({ label, onPress, disabled, color }: { label: string; onPress: () => void; disabled: boolean; color: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} hitSlop={8} onPress={() => { haptic.light(); onPress(); }}>
      <Text style={{ color, fontFamily: font.medium, fontSize: 14, opacity: disabled ? 0.45 : 1 }}>{label}</Text>
    </Pressable>
  );
}
