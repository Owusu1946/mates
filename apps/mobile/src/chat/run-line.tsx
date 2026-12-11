import type { WorkflowCard } from "@expojet/api-contract";
import { runLine, shortDuration, type RunLineTone } from "@muse-clone/code-core/timeline";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useBuildActivity } from "../code/build-activity";
import { useCodeRun } from "../code/use-code-run";
import { addressOf, useSite } from "../code/use-site";
import { haptic } from "../haptics";
import { useTheme } from "../theme/provider";
import { ChatIcon } from "./chat-icon";
import { ShimmerText } from "./shimmer-text";

const GREEN = "#30A46C";
const FILES_SHOWN = 3;
const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

/**
 * A mate building something, as one line in the chat (the desktop's run line): what it's doing
 * now in plain words, then what it made, with a way to have a look. It reads the run itself, so
 * it's current wherever the chat is. When the run needs your OK, the answer is right here.
 */
export function RunLine({ state, preview = false }: { state: WorkflowCard; preview?: boolean }) {
  const code = state.code!;
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const run = useCodeRun(preview ? null : code.runId);
  const status = run.loaded ? run.status : code.status;
  const line = useMemo(() => runLine(run.items, status, code.repo, code.pr?.number ?? null), [run.items, status, code.repo, code.pr?.number]);
  // A live site the run changed can be updated from here; a cloud project only.
  const site = useSite(code.place === "computer" || preview ? null : code.projectId, line.tone === "done");
  const published = site.data?.site ?? null;
  const working = line.tone === "working";
  const [answering, setAnswering] = useState(false);
  // On the Lock Screen and in the Dynamic Island too, with a ring that fills as it goes.
  useBuildActivity({ runId: code.runId, title: code.repo, projectId: code.projectId ?? null, items: run.items, status, loaded: run.loaded, enabled: !preview });

  // A run you watched finish gets a tap of the haptics, so it reads as done without looking.
  const was = useRef<RunLineTone | null>(null);
  useEffect(() => {
    if (was.current === "working" && line.tone === "done") haptic.success();
    was.current = line.tone;
  }, [line.tone]);

  const openRun = () => {
    if (preview) return;
    haptic.selection();
    router.push({ pathname: "/run/[id]", params: { id: code.runId, name: code.repo, ...(code.projectId ? { projectId: code.projectId } : {}), ...(code.place ? { place: code.place } : {}) } } as never);
  };
  const haveALook = () => {
    if (!code.projectId || preview) return;
    haptic.light();
    router.push({ pathname: "/app-view", params: { projectId: code.projectId, name: code.repo } } as never);
  };
  const answer = async (allow: boolean) => {
    if (!line.approval || answering) return;
    haptic.selection();
    setAnswering(true);
    try {
      await run.answer(line.approval.id, allow);
    } catch (error) {
      Alert.alert("That didn’t reach your mate", error instanceof Error ? error.message : "Try again.");
    } finally {
      setAnswering(false);
    }
  };

  const text = line.tone === "waiting" && line.approval ? `Needs your OK to ${line.approval.verb} ${line.approval.command}` : !run.loaded && working ? `Working in ${code.repo}` : line.text;
  const textStyle = { fontFamily: "DMSans_500Medium", fontSize: 14.5, letterSpacing: 0.1 } as const;

  return (
    <Animated.View entering={FadeIn.duration(180)} style={{ marginVertical: 8, gap: 9 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${text}. Open the run.`}
        accessibilityLiveRegion={working ? "polite" : "none"}
        onPress={openRun}
        hitSlop={6}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 26, opacity: pressed ? 0.6 : 1 })}
      >
        <Mark tone={line.tone} />
        {working ? (
          <ShimmerText text={text} active style={textStyle} />
        ) : (
          <Text numberOfLines={2} style={[textStyle, { flexShrink: 1, color: line.tone === "failed" ? colors.error : line.tone === "stopped" ? colors.textMuted : colors.text }]}>
            {text}
          </Text>
        )}
        {!working && line.seconds !== null && line.tone !== "waiting" && <Text style={{ color: colors.textMuted, fontFamily: "DMSans_400Regular", fontSize: 12.5 }}>· {shortDuration(line.seconds)}</Text>}
        <ChatIcon name="next" color={colors.textMuted} size={14} />
      </Pressable>

      {line.tone === "waiting" && (
        <View style={{ flexDirection: "row", gap: 8, paddingLeft: 26 }}>
          <Pill label={answering ? "Sending…" : "Allow"} onPress={() => void answer(true)} disabled={answering} strong />
          <Pill label="Not now" onPress={() => void answer(false)} disabled={answering} />
        </View>
      )}

      {line.tone === "done" && code.projectId && (
        <View style={{ flexDirection: "row", gap: 8, paddingLeft: 26 }}>
          <Pill label="Have a look" onPress={haveALook} strong />
          {published?.status === "publishing" ? (
            <Pill label="Publishing…" onPress={() => undefined} disabled />
          ) : published?.status === "live" && published.behind ? (
            <Pill label="Publish update" onPress={() => void site.publish().then((result) => "error" in result && Alert.alert("Couldn’t publish", result.error))} />
          ) : published?.status === "live" ? (
            <Pill label={addressOf(published.url)} onPress={() => router.push({ pathname: "/site", params: { projectId: code.projectId!, name: code.repo } } as never)} />
          ) : null}
        </View>
      )}

      {!working && line.files.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4, paddingLeft: 26 }}>
          {line.files.slice(0, FILES_SHOWN).map((file) => (
            <Text key={file.path} numberOfLines={1} style={{ fontFamily: "Menlo", fontSize: 11.5, color: colors.textSecondary }}>
              {fileName(file.path)}{" "}
              <Text style={{ color: isDark ? "#6ee7a0" : "#18733c" }}>+{file.additions}</Text>
              <Text style={{ color: isDark ? "#fda4af" : "#b42335" }}> −{file.deletions}</Text>
            </Text>
          ))}
          {line.files.length > FILES_SHOWN && <Text style={{ fontFamily: "DMSans_400Regular", fontSize: 12, color: colors.textMuted }}>and {line.files.length - FILES_SHOWN} more</Text>}
        </View>
      )}
    </Animated.View>
  );
}

function Mark({ tone }: { tone: RunLineTone }) {
  const { colors } = useTheme();
  const box = { width: 18, alignItems: "center" } as const;
  if (tone === "done") return <View style={box}><ChatIcon name="check" color={GREEN} size={16} /></View>;
  if (tone === "failed") return <View style={box}><ChatIcon name="close" color={colors.error} size={15} /></View>;
  if (tone === "stopped") return <View style={box}><View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: colors.textMuted }} /></View>;
  if (tone === "waiting") return <View style={box}><View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: "#E5A36F" }} /></View>;
  return <View style={box}><ChatIcon name="sparkles" color={colors.textMuted} size={15} /></View>;
}

function Pill({ label, onPress, disabled = false, strong = false }: { label: string; onPress: () => void; disabled?: boolean; strong?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ height: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: "center", backgroundColor: strong ? colors.text : colors.surface, borderWidth: strong ? 0 : 1, borderColor: colors.border, opacity: disabled ? 0.5 : pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}
    >
      <Text style={{ color: strong ? colors.background : colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 13.5 }}>{label}</Text>
    </Pressable>
  );
}
