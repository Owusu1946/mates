import { formatElapsed, groupSummary, isActive, liveRun, patchFileStat, type Patch, type RunItem, type Step } from "@muse-clone/code-core/timeline";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChatIcon } from "../../../src/chat/chat-icon";
import { ShimmerText } from "../../../src/chat/shimmer-text";
import { useCodeRun } from "../../../src/code/use-code-run";
import { siteLabel, useSite } from "../../../src/code/use-site";
import { RichText } from "../../../src/components/rich-text/rich-text";
import { haptic } from "../../../src/haptics";
import { useTheme } from "../../../src/theme/provider";

const GREEN = "#30A46C";
const AMBER = "#E5A36F";
const mono = { fontFamily: "Menlo", fontSize: 12, lineHeight: 18 } as const;

/**
 * A run, read only, as the phone shows it (T3 Code's mobile thread, apps/mobile ThreadFeed): what
 * you asked, what the mate said, the work it did folded into groups, and what it changed. When it
 * needs your OK, the question sits in the timeline with the answer buttons (T3 Code's
 * PendingApprovalCard). Where a composer would be, a bar says where it works and how it's doing.
 */
export default function RunScreen() {
  const params = useLocalSearchParams<{ id: string; name?: string; projectId?: string; place?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const run = useCodeRun(params.id ?? null);
  // A cloud website can be published from its run (app/(app)/site.tsx).
  const site = useSite(params.place === "computer" ? null : params.projectId, run.status === "done");
  const siteNow = siteLabel(site.data);
  const view = useMemo(() => liveRun(run.items, run.status), [run.items, run.status]);
  const active = isActive(run.status);
  const [stopping, setStopping] = useState(false);
  const name = params.name || "Your project";

  const stop = () =>
    Alert.alert("Stop now?", "What it made so far stays where it is.", [
      { text: "Keep going", style: "cancel" },
      {
        text: "Stop",
        style: "destructive",
        onPress: async () => {
          setStopping(true);
          try {
            await run.stop();
          } catch (error) {
            Alert.alert("Couldn’t stop it", error instanceof Error ? error.message : "Try again.");
          } finally {
            setStopping(false);
          }
        },
      },
    ]);
  const haveALook = () => {
    if (!params.projectId) return;
    haptic.light();
    router.push({ pathname: "/app-view", params: { projectId: params.projectId, name } } as never);
  };

  const status = view.waitingOn ? "Needs your OK" : active ? "Working" : run.status === "done" ? "Done" : run.status === "cancelled" ? "Stopped" : "Couldn’t finish";
  const statusColor = view.waitingOn ? AMBER : active ? colors.textMuted : run.status === "done" ? GREEN : run.status === "cancelled" ? colors.textMuted : colors.error;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 12, paddingBottom: 8, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 0.5, borderBottomColor: colors.border }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={() => router.back()} style={{ padding: 6 }}>
          <ChatIcon name="close" color={colors.text} size={22} />
        </Pressable>
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 15.5 }}>{name}</Text>
          <Text style={{ color: statusColor, fontFamily: "DMSans_500Medium", fontSize: 12 }}>{status}</Text>
        </View>
        <View style={{ width: 34 }} />
      </View>

      {!run.loaded ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          {run.error ? <Text style={{ color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 15 }}>Couldn’t open this run.</Text> : <ActivityIndicator />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 24, gap: 16 }}>
          {view.items.map((item) => (
            <Animated.View key={item.id} entering={FadeIn.duration(160)}>
              <Row item={item} onAnswer={run.answer} />
            </Animated.View>
          ))}
          {view.live && (
            <View style={{ gap: 6 }}>
              {view.live.steps.slice(-3).map((step) => <StepLine key={step.id} step={step} />)}
              {view.live.current && <ShimmerText text={stepTitle(view.live.current)} active style={{ fontFamily: "DMSans_500Medium", fontSize: 14 }} />}
            </View>
          )}
          {active && !view.live && !view.waitingOn && <ShimmerText text={view.items.some((item) => item.type === "work") ? "Working…" : "Getting ready…"} active style={{ fontFamily: "DMSans_500Medium", fontSize: 14 }} />}
        </ScrollView>
      )}

      {/* T3 Code's ReadOnlyComposerBar: what the run is and how it's doing, then its action. */}
      <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: insets.bottom + 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 26, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingVertical: 8, paddingLeft: 16, paddingRight: 8, minHeight: 52 }}>
          <ChatIcon name={params.place === "computer" ? "computer" : "globe"} color={colors.textMuted} size={16} />
          <Text numberOfLines={1} style={{ flex: 1, color: colors.textSecondary, fontFamily: "DMSans_500Medium", fontSize: 13.5 }}>
            {params.place === "computer" ? "On your computer" : "In the cloud"} · {name}
          </Text>
          {active ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Stop" disabled={stopping} onPress={stop} style={({ pressed }) => ({ height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: "center", borderWidth: 1, borderColor: colors.border, opacity: stopping ? 0.5 : pressed ? 0.7 : 1 })}>
              <Text style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 13.5 }}>{stopping ? "Stopping…" : "Stop"}</Text>
            </Pressable>
          ) : run.status === "done" && params.projectId ? (
            <View style={{ flexDirection: "row", gap: 6 }}>
            {siteNow && (
              <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/site", params: { projectId: params.projectId!, name } } as never)} style={({ pressed }) => ({ height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: "center", borderWidth: 1, borderColor: colors.border, opacity: pressed ? 0.7 : 1 })}>
                <Text style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 13.5 }}>{siteNow}</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" onPress={haveALook} style={({ pressed }) => ({ height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: "center", backgroundColor: colors.text, opacity: pressed ? 0.75 : 1 })}>
              <Text style={{ color: colors.background, fontFamily: "DMSans_600SemiBold", fontSize: 13.5 }}>Have a look</Text>
            </Pressable>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

/** A step as one line: what it did, then what to. */
function stepTitle(step: Step) {
  if (step.kind === "edit" && step.target) return `${step.label} ${fileName(step.target)}`;
  if (step.kind === "think") return step.label;
  return step.target ? `${step.label} ${step.target}` : step.label;
}

function Row({ item, onAnswer }: { item: RunItem; onAnswer: (requestId: string, allow: boolean) => Promise<void> }) {
  const { colors } = useTheme();
  if (item.type === "message") {
    if (item.author === "me") {
      return (
        <View style={{ alignSelf: "flex-end", maxWidth: "86%", paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18, backgroundColor: colors.surface, opacity: item.pending ? 0.6 : 1 }}>
          <Text style={{ color: colors.text, fontFamily: "DMSans_400Regular", fontSize: 15, lineHeight: 21 }}>{item.text}</Text>
        </View>
      );
    }
    return <RichText colors={{ text: colors.text, muted: colors.textMuted, surface: colors.surface, border: colors.border }}>{item.text}</RichText>;
  }
  if (item.type === "work") return <WorkGroup steps={item.steps} durationMs={item.durationMs} />;
  if (item.type === "approval") return <Approval item={item} onAnswer={onAnswer} />;
  return <Changes patches={item.patches} />;
}

/** A turn's work, folded: how long and what it did, open for the steps. */
function WorkGroup({ steps, durationMs }: { steps: Step[]; durationMs: number }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const summary = groupSummary(steps);
  return (
    <View style={{ gap: 8 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => (haptic.selection(), setOpen(!open))} hitSlop={6} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.textMuted, fontFamily: "DMSans_500Medium", fontSize: 13 }}>
          Worked for {formatElapsed(durationMs)}{summary ? ` · ${summary}` : ""}
        </Text>
        <ChatIcon name="chevronDown" color={colors.textMuted} size={13} />
      </Pressable>
      {open && (
        <View style={{ gap: 6, paddingLeft: 10, borderLeftWidth: 1, borderLeftColor: colors.border }}>
          {steps.map((step) => <StepLine key={step.id} step={step} />)}
        </View>
      )}
    </View>
  );
}

function StepLine({ step }: { step: Step }) {
  const { colors } = useTheme();
  return (
    <Text numberOfLines={2} style={{ color: step.failed ? colors.error : colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 13, lineHeight: 18 }}>
      {stepTitle(step)}
    </Text>
  );
}

/** T3 Code's PendingApprovalCard: what it wants to do, in its own words, then the answer. */
function Approval({ item, onAnswer }: { item: Extract<RunItem, { type: "approval" }>; onAnswer: (requestId: string, allow: boolean) => Promise<void> }) {
  const { colors } = useTheme();
  const [sending, setSending] = useState(false);
  const answer = async (allow: boolean) => {
    haptic.selection();
    setSending(true);
    try {
      await onAnswer(item.id, allow);
    } catch (error) {
      Alert.alert("That didn’t reach your mate", error instanceof Error ? error.message : "Try again.");
    } finally {
      setSending(false);
    }
  };
  if (item.state !== "open") {
    return (
      <Text style={{ color: colors.textMuted, fontFamily: "DMSans_400Regular", fontSize: 13 }}>
        {item.state === "allowed" ? "You allowed it to" : "You didn’t let it"} {item.verb} <Text style={mono}>{item.command}</Text>
      </Text>
    );
  }
  return (
    <View style={{ gap: 10, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <Text style={{ color: AMBER, fontFamily: "DMSans_600SemiBold", fontSize: 11, letterSpacing: 1, textTransform: "uppercase" }}>Needs your OK</Text>
      <Text style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 16 }}>It wants to {item.verb}</Text>
      <ScrollView style={{ maxHeight: 140 }} nestedScrollEnabled>
        <Text selectable style={[mono, { color: colors.textSecondary }]}>{item.command}</Text>
      </ScrollView>
      <Text style={{ color: colors.textMuted, fontFamily: "DMSans_400Regular", fontSize: 12.5 }}>{item.reason}</Text>
      <View style={{ gap: 8 }}>
        <Pressable accessibilityRole="button" disabled={sending} onPress={() => void answer(true)} style={({ pressed }) => ({ height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: colors.text, opacity: sending ? 0.5 : pressed ? 0.8 : 1 })}>
          <Text style={{ color: colors.background, fontFamily: "DMSans_600SemiBold", fontSize: 15 }}>{sending ? "Sending…" : "Allow"}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={sending} onPress={() => void answer(false)} style={({ pressed }) => ({ height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, opacity: sending ? 0.5 : pressed ? 0.7 : 1 })}>
          <Text style={{ color: colors.error, fontFamily: "DMSans_600SemiBold", fontSize: 15 }}>Don’t</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** The files a turn changed, with their counts. */
function Changes({ patches }: { patches: Patch[] }) {
  const { colors, isDark } = useTheme();
  const files = patches.map(patchFileStat);
  return (
    <View style={{ gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 14 }}>{files.length === 1 ? "1 file changed" : `${files.length} files changed`}</Text>
      {files.map((file) => (
        <View key={file.path} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text numberOfLines={1} style={[mono, { flex: 1, color: colors.textSecondary }]}>{file.path}</Text>
          <Text style={[mono, { color: isDark ? "#6ee7a0" : "#18733c" }]}>+{file.additions}</Text>
          <Text style={[mono, { color: isDark ? "#fda4af" : "#b42335" }]}>−{file.deletions}</Text>
        </View>
      ))}
    </View>
  );
}
