import { isUsefulCard } from "./timing-store";
import { SVG } from "@mhaadi/svg/react-native";
import { escapeSvgAttribute } from "@muse-clone/client-core/svg";
import {
  ActionBarPrimitive,
  AuiIf,
  BranchPickerPrimitive,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
} from "@assistant-ui/react-native";
import * as Clipboard from "expo-clipboard";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type FlatList,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Drawer, useDrawerProgress } from "react-native-drawer-layout";
import Animated, {
  Easing,
  FadeIn,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { EmptyChatAvatar } from "../components/polygon-avatar/empty-chat-avatar";
import { RichText } from "../components/rich-text/rich-text";
import { useTheme } from "../theme/provider";
import * as WebBrowser from "expo-web-browser";
import { linkify } from "./links";
import { ChatIcon } from "./chat-icon";
import { ChatSyncContext, ChatSyncNotice } from "./chat-sync";
import { isMessageLive, isWaitingPlaceholder, ToolWorkflowCard, useQuietChatActivity } from "./workflow-card";
import { PulseDot } from "./pulse-dot";
import { NEEDS_YOU, useComputer } from "../computer/use-computer";
import { AppResponseCard } from "./app-results";
import { RidesCard } from "./rides-card";
import { RideLocationCard } from "./ride-location-card";
import { BrowserCard } from "./browser-card";
import type { WorkflowCard } from "@expojet/api-contract";
import { useAuth } from "@clerk/expo";
import { cancelBackgroundChat, runRequest } from "./background-chat";
import { FeedbackSheet, type FeedbackReason } from "./feedback-sheet";
import { markSendTapped, takeFirstTextLayoutMs, markFirstUsefulLayout, markChatNavigationLayout } from "./chat-timing";
import { ScheduleCard } from "./schedule-card";
import { MemoriesChip, MemoryCard } from "./memory-card";
import { GitHubConnectCard } from "./github-connect-card";
import { ConsultCard } from "./consult-card";
import { ComparisonCard } from "./comparison-card";
import { PlanCard } from "./plan-card";
import { MatesList } from "./drawer-mates-list";
import { DEFAULT_GRADIENT, useChats, useCurrentChat, useLeaderName, useMateActions, useMateName, useMates, useThreadTitle, type ChatSummary, type MateSummary } from "../mates/data";
import { Glow } from "../onboarding/glow";
import { GroupAvatar, MateAvatar } from "../mates/mate-avatar";
import { MateCard, MissionBanner, TeamCard } from "../mates/mission";
import { useToast } from "../components/toast";
import { HandoffCard, NoteChip } from "../mates/relay";
import { CHIEF_OF_STAFF, collaboratorRefreshDue, mentionDraft, mentionMatesForChat, showChiefOfStaff, visibleMentionText, webSearchDraft } from "./mention-choices";
import { CodeCard } from "./code-card";
import { isRoutineActivity } from "./activity-visibility";
import { ComputerCard } from "./computer-card";
import { FriendRequestCard } from "./friend-request-card";
import { PageCard } from "../pages/page-card";
import { AppPageCard } from "../pages/app-page-card";
import { DeckCard } from "../decks/deck-card";
import { SourcesCard } from "./sources-card";
import { ComposerTextInput } from "./composer-input";
import { ActionApproval } from "./action-approval";
import { AppLogo } from "../connections/app-connection";
import { createApiClient } from "../data/api";
import type { AppConnection } from "@expojet/api-contract";
import { GlassContainer, GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { LiquidGlassButton } from "../components/ui/liquid-glass-button";
import * as Haptics from "expo-haptics";
import { VoiceDictationBar } from "./voice-dictation-bar";
import { useDictation } from "./use-dictation";
import {
  startVoiceTranscription,
  type VoiceTranscriptionSession,
} from "./voice-transcription";
import { ComposerPlusMenu, type PlusMenuOption } from "./composer-plus-menu";
import { ComposerCameraSheet } from "./composer-camera-sheet";
import { ComposerAttachmentChip, MessageAttachments } from "./attachment-views";
import { DOCUMENT_TYPES, MAX_ATTACHMENTS, prepareImage, uploadAttachment, type UploadSource } from "./attachments";
import { LimitReply, limitError, UsageLine } from "../usage/usage-notice";
import { useUsage } from "../usage/use-usage";
import { WatchCard } from "./watch-card";
import { MeetingPrepCard } from "./meeting-prep-card";
import { MorningBriefCard, parseMorningBrief } from "./morning-brief-card";
import { ThinkingStatus } from "./thinking-status";
import { delegationMessageIndex, notificationMessageIndex } from "./run-message-target";

// Finora's chat palette, scoped to this screen.
const palettes = {
  light: {
    background: "#ffffff",
    foreground: "#18181b",
    muted: "#f4f4f5",
    mutedForeground: "#71717a",
    border: "#e4e4e7",
    composer: "#fafafa",
    primary: "#18181b",
    primaryForeground: "#fafafa",
    destructive: "#dc2626",
    destructiveSurface: "rgba(220, 38, 38, 0.08)",
  },
  dark: {
    background: "#18181b",
    foreground: "#fafafa",
    muted: "#3f3f46",
    mutedForeground: "#a1a1aa",
    border: "rgba(255, 255, 255, 0.1)",
    composer: "#232326",
    primary: "#e4e4e7",
    primaryForeground: "#18181b",
    destructive: "#f87171",
    destructiveSurface: "rgba(248, 113, 113, 0.12)",
  },
};

function useChatColors() {
  const { isDark } = useTheme();
  return isDark ? palettes.dark : palettes.light;
}

type ChatIconName = React.ComponentProps<typeof ChatIcon>["name"];
type ChatPalette = (typeof palettes)["light"];

const EMPTY_CHAT_WIDTH = 340;
const EMPTY_CHAT_AVATAR_SIZE = 104;

const EMPTY_SUGGESTION_INTERVAL_MS = 4_000;
const EMPTY_PROMPT_BLOCK_HEIGHT = 120;
const EMPTY_PROMPT_OUT_MS = 160;
const EMPTY_PROMPT_IN_MS = 240;
const EMPTY_PROMPT_VERTICAL_PADDING = 18;
const EMPTY_SCREEN_TAP_GLOW_SIZE = 360;

const suggestionSpots: { prompt: string; chip: string; icon: ChatIconName }[] = [
  { prompt: "Help me plan my week", chip: "Plan", icon: "tasks" },
  { prompt: "Help me explore an idea", chip: "Explore", icon: "ideas" },
  { prompt: "Help me draft something", chip: "Draft", icon: "compose" },
  { prompt: "Help me think this through", chip: "Think", icon: "feed" },
];

function glowColorForChat(chat: ChatSummary | null): string {
  if (chat?.kind === "group" && chat.members[0]) return chat.members[0].gradient[1];
  if (chat?.mate) return chat.mate.gradient[1];
  return DEFAULT_GRADIENT[1];
}

function EmptyChatRotatingPrompt({
  index,
  colors,
  accent,
  reducedMotion,
}: {
  index: number;
  colors: ChatPalette;
  accent: string;
  reducedMotion: boolean;
}) {
  const [displayed, setDisplayed] = useState(index);
  const spot = suggestionSpots[displayed]!;
  const opacity = useSharedValue(1);
  const translateY = useSharedValue(0);
  const scale = useSharedValue(1);
  const settledIndex = useRef(index);

  useEffect(() => {
    if (reducedMotion) {
      setDisplayed(index);
      settledIndex.current = index;
      opacity.value = 1;
      translateY.value = 0;
      scale.value = 1;
      return;
    }
    if (settledIndex.current === index) return;
    settledIndex.current = index;

    const arrive = (next: number) => {
      setDisplayed(next);
      translateY.value = 4;
      scale.value = 0.99;
      const easeOut = Easing.bezier(0.22, 1, 0.36, 1);
      opacity.value = withTiming(1, { duration: EMPTY_PROMPT_IN_MS, easing: easeOut });
      translateY.value = withTiming(0, { duration: EMPTY_PROMPT_IN_MS, easing: easeOut });
      scale.value = withTiming(1, { duration: EMPTY_PROMPT_IN_MS, easing: easeOut });
    };
    opacity.value = withTiming(0, { duration: EMPTY_PROMPT_OUT_MS, easing: Easing.inOut(Easing.quad) }, (done) => {
      if (done) runOnJS(arrive)(index);
    });
  }, [index, reducedMotion, opacity, scale, translateY]);

  const motion = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));
  return (
    <ThreadPrimitive.Suggestion
      prompt={spot.prompt}
      send
      accessibilityLabel={`Send suggestion: ${spot.prompt}`}
      style={({ pressed }: { pressed: boolean }) => ({
        width: "100%",
        opacity: pressed ? 0.9 : 1,
      })}
    >
      <Animated.View style={[{ width: "100%", alignItems: "center" }, motion]}>
        <View style={{ width: "100%", paddingVertical: EMPTY_PROMPT_VERTICAL_PADDING }}>
          <View
            style={{
              width: "100%",
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
              backgroundColor: colors.composer,
              borderRadius: 26,
              borderCurve: "continuous",
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              paddingHorizontal: 16,
              paddingVertical: 16,
            }}
          >
            <View
              style={{
                width: 46,
                height: 46,
                borderRadius: 16,
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              <View style={{ ...StyleSheet.absoluteFill, backgroundColor: accent, opacity: 0.16 }} />
              <ChatIcon name={spot.icon} color={accent} size={22} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text
                style={{
                  color: accent,
                  fontFamily: "DMSans_600SemiBold",
                  fontSize: 12,
                  letterSpacing: 0.4,
                }}
              >
                {spot.chip}
              </Text>
              <Text
                style={{
                  color: colors.foreground,
                  fontFamily: "DMSans_600SemiBold",
                  fontSize: 16,
                  lineHeight: 21,
                  letterSpacing: -0.3,
                }}
              >
                {spot.prompt}
              </Text>
            </View>
          </View>
        </View>
      </Animated.View>
    </ThreadPrimitive.Suggestion>
  );
}

function MessageActions({ user }: { user: boolean }) {
  const colors = useChatColors();
  const { getToken } = useAuth();
  const toast = useToast();
  const messageId = useAuiState((state) => state.message.id);
  const live = useAuiState(isMessageLive);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackSheetOpen, setFeedbackSheetOpen] = useState(false);
  const branchNumber = useAuiState((state) => state.message.branchNumber);
  const branchCount = useAuiState((state) => state.message.branchCount);
  // Resuming a task (approve, connect, pick) continues the reply; it is not an alternative answer.
  const resumed = useAuiState(
    (state) => (state.message.metadata as { custom?: { resumed?: boolean } } | undefined)?.custom?.resumed === true,
  );
  const iconButton = {
    width: 28,
    height: 28,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    borderRadius: 14,
  };
  const feedbackPath = `messages/${encodeURIComponent(messageId)}/feedback`;
  const removeFeedback = async () => {
    if (feedbackBusy) return;
    const previous = feedback;
    setFeedback(null);
    setFeedbackBusy(true);
    try {
      await runRequest(getToken, feedbackPath, undefined, undefined, { method: "DELETE" });
    } catch {
      setFeedback(previous);
      toast.show({ message: "Couldn’t update feedback. Try again.", tone: "error" });
    } finally {
      setFeedbackBusy(false);
    }
  };
  const ratePositive = async () => {
    if (feedbackBusy || live) return;
    if (feedback === "up") return removeFeedback();
    const previous = feedback;
    setFeedback("up");
    setFeedbackBusy(true);
    try {
      await runRequest(getToken, feedbackPath, { rating: "up" });
    } catch {
      setFeedback(previous);
      toast.show({ message: "Couldn’t save feedback. Try again.", tone: "error" });
    } finally {
      setFeedbackBusy(false);
    }
  };
  const rateNegative = async (reason: FeedbackReason, note: string) => {
    if (feedbackBusy || live) return;
    const previous = feedback;
    setFeedback("down");
    setFeedbackBusy(true);
    try {
      await runRequest(getToken, feedbackPath, { rating: "down", reason, note });
      setFeedbackSheetOpen(false);
      toast.show({ message: "Thanks, that helps.", tone: "success" });
    } catch {
      setFeedback(previous);
      toast.show({ message: "Couldn’t save feedback. Try again.", tone: "error" });
    } finally {
      setFeedbackBusy(false);
    }
  };
  const tapNegative = () => {
    if (feedbackBusy || live) return;
    if (feedback === "down") void removeFeedback();
    else setFeedbackSheetOpen(true);
  };
  return (
    <>
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
        marginTop: 6,
        marginLeft: -4,
      }}
    >
      {branchCount > 1 && !resumed && (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <BranchPickerPrimitive.Previous
            style={{ padding: 4, opacity: branchNumber <= 1 ? 0.35 : 1 }}
          >
            <ChatIcon
              name="previous"
              color={colors.mutedForeground}
              size={16}
            />
          </BranchPickerPrimitive.Previous>
          <Text
            style={{
              color: colors.mutedForeground,
              fontFamily: "DMSans_400Regular",
              fontSize: 13,
              fontVariant: ["tabular-nums"],
            }}
          >
            <BranchPickerPrimitive.Number /> / <BranchPickerPrimitive.Count />
          </Text>
          <BranchPickerPrimitive.Next
            style={{
              padding: 4,
              opacity: branchNumber >= branchCount ? 0.35 : 1,
            }}
          >
            <ChatIcon name="next" color={colors.mutedForeground} size={16} />
          </BranchPickerPrimitive.Next>
        </View>
      )}
      <ActionBarPrimitive.Copy
        copyToClipboard={async (value) => {
          await Clipboard.setStringAsync(value);
        }}
        style={iconButton}
      >
        {({ isCopied }) => (
          <ChatIcon
            name={isCopied ? "check" : "copy"}
            color={isCopied ? colors.foreground : colors.mutedForeground}
            size={16}
          />
        )}
      </ActionBarPrimitive.Copy>
      {user ? (
        <ActionBarPrimitive.Edit style={iconButton}>
          <ChatIcon name="edit" color={colors.mutedForeground} size={16} />
        </ActionBarPrimitive.Edit>
      ) : (
        <>
          <ActionBarPrimitive.Reload style={iconButton}>
            <ChatIcon name="reload" color={colors.mutedForeground} size={16} />
          </ActionBarPrimitive.Reload>
          <Pressable accessibilityRole="button" accessibilityLabel="Good response" accessibilityState={{ selected: feedback === "up", disabled: feedbackBusy || live }} disabled={feedbackBusy || live} onPress={() => void ratePositive()} style={[iconButton, feedback === "up" && { backgroundColor: colors.primary }, (feedbackBusy || live) && { opacity: 0.5 }]}>
            <ChatIcon
              name="thumbsUp"
              color={feedback === "up" ? colors.primaryForeground : colors.mutedForeground}
              size={16}
            />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Bad response" accessibilityState={{ selected: feedback === "down", disabled: feedbackBusy || live }} disabled={feedbackBusy || live} onPress={tapNegative} style={[iconButton, feedback === "down" && { backgroundColor: colors.primary }, (feedbackBusy || live) && { opacity: 0.5 }]}>
            <ChatIcon
              name="thumbsDown"
              color={feedback === "down" ? colors.primaryForeground : colors.mutedForeground}
              size={16}
            />
          </Pressable>
        </>
      )}
    </View>
    {feedbackSheetOpen && <FeedbackSheet submitting={feedbackBusy} onClose={() => setFeedbackSheetOpen(false)} onSubmit={rateNegative} />}
    </>
  );
}

function ThinkingIndicator() {
  const quiet = useQuietChatActivity();
  const running = useAuiState(isMessageLive);
  const parts = useAuiState((state) => state.message.parts);
  const messageId = useAuiState((state) => state.message.id);
  const fallbackName = useMateName();
  const chat = useCurrentChat();
  const mates = useMates();
  const mentionedMateId = useAuiState((state) => {
    const latestUser = [...state.thread.messages].reverse().find((message) => message.role === "user");
    const text = latestUser?.content.filter((part) => part.type === "text").map((part) => part.text).join("\n") ?? "";
    return text.match(/@[^\n{}]{1,80}?\{([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}/i)?.[1] ?? null;
  });
  const mentionedMate = mentionedMateId ? mates.data?.mates.find((mate) => mate.id === mentionedMateId) : undefined;
  const currentMate = chat?.kind === "mate"
    ? chat.mate ?? undefined
    : chat?.kind === "group"
      ? chat.members.find((mate) => mate.id === chat.leaderMateId) ?? mates.data?.mates.find((mate) => mate.isDefault)
      : chat?.mate ?? mates.data?.mates.find((mate) => mate.isDefault);
  const mate = mentionedMate ?? currentMate;
  const mateName = mate?.name ?? fallbackName;
  const colors = useChatColors();
  const hasVisibleWork = parts.some((part) => part.type === "tool-call" && !isWaitingPlaceholder(part.result as WorkflowCard | undefined));
  const hasText = parts.some((part) => part.type === "text" && part.text.trim().length > 0);
  const shouldShow = running && !hasVisibleWork && !hasText;
  const [shownFor, setShownFor] = useState<string | null>(null);
  useEffect(() => {
    if (!shouldShow) {
      setShownFor(null);
      return;
    }
    const timer = setTimeout(() => setShownFor(messageId), 300);
    return () => clearTimeout(timer);
  }, [messageId, shouldShow]);
  if (!shouldShow || shownFor !== messageId) return null;
  return <ThinkingStatus mateName={mateName} gradient={mate?.gradient} shape={mate?.shape} mutedColor={colors.mutedForeground} />;
}

function MessageEditComposer() {
  const colors = useChatColors();
  return (
    <View
      style={{
        width: "100%",
        borderRadius: 32,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.composer,
        padding: 10,
        gap: 8,
      }}
    >
      <ComposerTextInput
        autoFocus
        multiline
        maxLength={4000}
        placeholder="Edit message…"
        placeholderTextColor={colors.mutedForeground}
        style={{
          color: colors.foreground,
          fontFamily: "DMSans_400Regular",
          fontSize: 17,
          lineHeight: 22,
          minHeight: 28,
          maxHeight: 132,
          paddingHorizontal: 10,
          paddingVertical: 6,
        }}
      />
      <View
        style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}
      >
        <ComposerPrimitive.Cancel
          accessibilityLabel="Cancel edit"
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: colors.mutedForeground, fontSize: 18 }}>×</Text>
        </ComposerPrimitive.Cancel>
        <ComposerPrimitive.Send
          accessibilityLabel="Save edit"
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: colors.primary,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ChatIcon name="check" color={colors.primaryForeground} size={16} />
        </ComposerPrimitive.Send>
      </View>
    </View>
  );
}

function useConnectedMentionApps() {
  const { getToken, userId } = useAuth();
  const tokenRef = useRef(getToken);
  tokenRef.current = getToken;
  const api = useMemo(() => createApiClient(() => tokenRef.current()), []);
  return useQuery({
    queryKey: ["connected-apps", userId, "mentions"],
    enabled: !!userId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const apps: AppConnection[] = [];
      let cursor: string | undefined;
      do {
        const response = await api.v1.apps.$get({
          query: { connected: "true", ...(cursor ? { cursor } : {}) },
        });
        if (!response.ok) throw new Error("Couldn’t load connected apps.");
        const page = (await response.json()) as {
          apps: AppConnection[];
          nextCursor: string | null;
        };
        apps.push(...page.apps.filter((app) => app.connected || app.noAuth));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return apps;
    },
  });
}

function UserText({ text }: { text: string }) {
  const colors = useChatColors();
  const shown = visibleMentionText(text);
  const appsQuery = useConnectedMentionApps();
  const routedApp = (appsQuery.data ?? [])
    .filter((app) => shown.endsWith(`@${app.name}`))
    .sort((a, b) => b.name.length - a.name.length)[0];
  const visibleText = routedApp
    ? shown.slice(0, -(`@${routedApp.name}`.length)).trimEnd()
    : shown;
  const likelyLong = visibleText.length > 240 || visibleText.split("\n").length > 6;
  const [collapsible, setCollapsible] = useState(likelyLong);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    setCollapsible(likelyLong);
    setExpanded(false);
  }, [likelyLong, visibleText]);
  return (
    <View style={{ alignItems: "flex-start", gap: 7 }}>
      <Text
        selectable
        numberOfLines={collapsible && !expanded ? 6 : undefined}
        onTextLayout={(event) => {
          if (event.nativeEvent.lines.length > 6) setCollapsible(true);
        }}
        style={{
          color: colors.foreground,
          fontFamily: "DMSans_400Regular",
          fontSize: 17,
          lineHeight: 22,
        }}
      >
        {/* Links show as typed (so copying keeps them whole), quietly underlined; a tap opens them. */}
        {linkify(visibleText).map((segment, i) =>
          segment.url ? (
            <Text
              key={i}
              accessibilityRole="link"
              suppressHighlighting={false}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                void WebBrowser.openBrowserAsync(segment.url!).catch(() => undefined);
              }}
              style={{ textDecorationLine: "underline", textDecorationColor: colors.mutedForeground }}
            >
              {segment.text}
            </Text>
          ) : (
            segment.text
          ),
        )}
      </Text>
      {routedApp && (
        <View
          accessibilityLabel={`Sent to ${routedApp.name}`}
          style={{ flexDirection: "row", alignItems: "center", gap: 7 }}
        >
          <AppLogo name={routedApp.name} logo={routedApp.logo} size={24} />
          <Text
            style={{
              color: colors.foreground,
              fontFamily: "DMSans_500Medium",
              fontSize: 14,
            }}
          >
            {routedApp.name}
          </Text>
        </View>
      )}
      {collapsible && (
        <Pressable
          accessibilityLabel={
            expanded ? "Show less of this message" : "Show all of this message"
          }
          onPress={() => setExpanded((current) => !current)}
          hitSlop={8}
          style={{ minHeight: 24, justifyContent: "center" }}
        >
          <Text
            style={{
              color: colors.mutedForeground,
              fontFamily: "DMSans_600SemiBold",
              fontSize: 13,
            }}
          >
            {expanded ? "Show less" : "Show more"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/**
 * A tool call's card. One component for the life of the app: assistant-ui mounts `renderToolCall`
 * as a component, so a new function each render would unmount and remount every card in the
 * message on every streamed token (losing what's typed in them, refetching, flickering).
 */
function ToolCallPart({ part }: { part: { result?: unknown } }) {
  const cancelled = useAuiState((state) => state.message.status?.type === "incomplete" && state.message.status.reason === "cancelled");
  const runId = useAuiState((state) => {
    const custom = state.message.metadata?.custom as { delegationId?: unknown } | undefined;
    return typeof custom?.delegationId === "string" ? custom.delegationId : null;
  });
  // A stopped reply: cards that were still spinning read "Stopped".
  const card = shownCard(part.result as WorkflowCard | undefined, cancelled);
  const useful = isUsefulCard(card);
  useEffect(() => {
    if (!runId || !useful) return;
    const frame = requestAnimationFrame(() => markFirstUsefulLayout(runId));
    return () => cancelAnimationFrame(frame);
  }, [runId, useful]);
  if (!card) return <></>;
  if (card.recovery) return <ToolWorkflowCard state={card} />;
  if (card.lookupScopes?.length) return <AppResponseCard state={card} />;
  return (
    card.kind === "rides" ? <RidesCard state={card} /> : card.kind === "ride_location" ? <RideLocationCard state={card} /> : card.kind === "approval" ? <ActionApproval state={card} /> : card.kind === "speaker" ? <SpeakerLabel state={card} /> : card.kind === "team" ? <TeamCard state={card} /> : card.kind === "mate" ? <MateCard state={card} /> : card.kind === "handoff" ? <HandoffCard state={card} /> : card.kind === "comparison" ? <ComparisonCard state={card} /> : card.kind === "note" ? <NoteChip state={card} /> : card.kind === "code" ? <CodeCard state={card} /> : card.kind === "github" ? <GitHubConnectCard state={card} /> : card.kind === "deck" ? <DeckCard state={card} /> : card.kind === "sources" ? <SourcesCard state={card} /> : card.kind === "memory" ? <MemoryCard state={card} /> : card.kind === "memories" ? <MemoriesChip state={card} /> : card.kind === "consult" ? <ConsultCard state={card} /> : card.kind === "plan" ? <PlanCard state={card} /> : card.kind === "schedule" ? <ScheduleCard state={card} /> : card.kind === "watch" ? <WatchCard state={card} /> : card.kind === "prep" ? <MeetingPrepCard state={card} /> : card.kind === "browser" ? <BrowserCard state={card} /> : card.kind === "computer" ? <ComputerCard state={card} /> : card.kind === "friend_request" ? <FriendRequestCard state={card} /> : card.kind === "page" ? (card.page?.format === "app" ? <AppPageCard state={card} /> : <PageCard state={card} />) : ["choice", "results"].includes(
      card.kind,
    ) ? (
      <AppResponseCard state={card} />
    ) : (
      <ToolWorkflowCard state={card} />
    )
  );
}

/** A card as shown: in a stopped reply, one still spinning reads "Stopped" instead. */
function shownCard(card: WorkflowCard | undefined, cancelled: boolean): WorkflowCard | undefined {
  if (!card || !cancelled || card.phase !== "running") return card;
  return { ...card, phase: "error", label: "Stopped", detail: undefined };
}

/** Named for whoever the chat is with; only mounted when a reply fails. */
function ReplyFailed() {
  return <>{useMateName()} couldn’t reply. Please try again.</>;
}

/** A scheduled run's turn: a quiet marker, since the user didn't type it just now. */
function RoutineMarker({ title, at }: { title: string; at: Date }) {
  const colors = useChatColors();
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return (
    <MessagePrimitive.Root style={{ width: "100%", alignItems: "center", paddingVertical: 4 }}>
      <View accessibilityLabel={`Scheduled: ${title} at ${time}`} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: colors.muted }}>
        <ChatIcon name="clock" color={colors.mutedForeground} size={14} />
        <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontFamily: "DMSans_500Medium", fontSize: 13, maxWidth: 260 }}>
          {title} · {time}
        </Text>
      </View>
    </MessagePrimitive.Root>
  );
}

function ChatMessage() {
  const role = useAuiState((state) => state.message.role);
  const rawMorningBrief = useAuiState((state) => (state.message.metadata?.custom as { morningBrief?: unknown } | undefined)?.morningBrief);
  const morningBrief = useMemo(() => parseMorningBrief(rawMorningBrief), [rawMorningBrief]);
  const runId = useAuiState((state) => {
    const custom = state.message.metadata?.custom as { delegationId?: unknown } | undefined;
    return typeof custom?.delegationId === "string" ? custom.delegationId : null;
  });
  const { getToken } = useAuth();
  // A routine's, a fired watch's or a habit's turn: the user didn't type it just now, so it shows as a marker.
  const routineTitle = useAuiState((state) => {
    const custom = state.message.metadata?.custom as { routine?: { title?: unknown }; watch?: { title?: unknown }; habit?: { title?: unknown } } | undefined;
    if (typeof custom?.routine?.title === "string") return custom.routine.title;
    if (typeof custom?.habit?.title === "string") return custom.habit.title;
    return typeof custom?.watch?.title === "string" ? `Watch triggered: ${custom.watch.title}` : null;
  });
  const createdAt = useAuiState((state) => state.message.createdAt);
  const running = useAuiState(isMessageLive);
  const editing = useAuiState((state) => state.message.composer.isEditing);
  const hasContent = useAuiState((state) =>
    state.message.content.some((part) => part.type !== "text" || part.text.trim().length > 0),
  );
  // A reply that's only a chip or card ("Memory updated", "New mate") has nothing to copy, rate or regenerate.
  const hasText = useAuiState((state) => state.message.content.some((part) => part.type === "text" && part.text.trim().length > 0));
  // Refused for usage: say so and when it comes back, instead of "couldn't reply · Try again".
  const limit = limitError(useAuiState((state) => state.message.status));
  const cancelled = useAuiState((state) => state.message.status?.type === "incomplete" && state.message.status.reason === "cancelled");
  const colors = useChatColors();
  const richColors = useMemo(() => ({ text: colors.foreground, muted: colors.mutedForeground, surface: colors.muted, border: colors.border, codeSurface: colors.background === "#18181b" ? "#48484f" : "#f1f1f3" }), [colors.background, colors.foreground, colors.mutedForeground, colors.muted, colors.border]);
  const user = role === "user";
  const onTextLayout = useCallback(() => {
    if (user || !runId || !hasText) return;
    requestAnimationFrame(() => {
      markFirstUsefulLayout(runId);
      const elapsedMs = takeFirstTextLayoutMs(runId);
      if (elapsedMs !== null) void runRequest(getToken, `runs/${runId}/first-text`, { elapsedMs }).catch(() => {});
    });
  }, [getToken, runId, user, hasText]);
  if (user && routineTitle) return <RoutineMarker title={routineTitle} at={createdAt} />;
  return (
    <MessagePrimitive.Root
      style={{
        alignItems: user ? "flex-end" : "stretch",
        width: "100%",
      }}
    >
      {user && !editing && <MessageAttachments colors={colors} />}
      {editing ? (
        <MessageEditComposer />
      ) : user && !hasContent ? null : (
        <View
          style={{
            width: user ? undefined : "100%",
            maxWidth: user ? "82%" : "100%",
            backgroundColor: user ? colors.muted : "transparent",
            borderRadius: user ? 22 : 0,
            borderCurve: "continuous",
            borderWidth: user ? StyleSheet.hairlineWidth : 0,
            borderColor: colors.border,
            paddingHorizontal: user ? 16 : 2,
            paddingVertical: user ? 12 : 2,
          }}
        >
          <MessagePrimitive.Content
            renderToolCall={ToolCallPart}
            renderText={({ part }) =>
              morningBrief ? (
                <MorningBriefCard brief={morningBrief} />
              ) : user ? (
                <UserText text={part.text} />
              ) : (
                <View onLayout={onTextLayout}><RichText colors={richColors}>{part.text}</RichText></View>
              )
            }
          />
        </View>
      )}
      {!user && <ThinkingIndicator />}
      {!user && cancelled && (
        <Text accessibilityLiveRegion="polite" style={{ marginTop: 6, paddingHorizontal: 2, color: colors.mutedForeground, fontFamily: "DMSans_400Regular", fontSize: 13.5 }}>
          Request was cancelled
        </Text>
      )}
      {limit ? (
        <ErrorPrimitive.Root style={{ marginTop: 8, paddingHorizontal: 2 }}>
          <LimitReply message={limit.message} code={limit.code} colors={colors} />
        </ErrorPrimitive.Root>
      ) : (
      <ErrorPrimitive.Root
        style={{
          marginTop: 8,
          padding: 12,
          borderRadius: 18,
          borderCurve: "continuous",
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.destructive,
          backgroundColor: colors.destructiveSurface,
        }}
      >
        <Text
          selectable
          style={{ color: colors.destructive, fontSize: 15, lineHeight: 20 }}
        >
          <ReplyFailed />
        </Text>
        <ActionBarPrimitive.Reload
          accessibilityLabel="Retry response"
          style={{ alignSelf: "flex-start", paddingTop: 8 }}
        >
          <Text
            style={{
              color: colors.foreground,
              fontSize: 14,
              fontFamily: "DMSans_600SemiBold",
            }}
          >
            Try again
          </Text>
        </ActionBarPrimitive.Reload>
      </ErrorPrimitive.Root>
      )}
      {!morningBrief && !editing && !running && (user || hasText) && <MessageActions user={user} />}
    </MessagePrimitive.Root>
  );
}

/** A group's mission status under the header; nothing for one-to-one chats. */
function GroupMissionBanner() {
  const chat = useCurrentChat();
  return chat?.kind === "group" ? <MissionBanner chatId={chat.id} /> : null;
}

/** Who is speaking in a group reply, above their part of it. */
function SpeakerLabel({ state }: { state: WorkflowCard }) {
  const colors = useChatColors();
  if (!state.speaker) return null;
  // Each mate's part of a team reply reads as its own message: a divider, then who's speaking.
  return (
    <View
      accessibilityRole="header"
      style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14, marginBottom: 4, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}
    >
      <MateAvatar gradient={state.speaker.gradient} shape={state.speaker.shape} size={28} still />
      <Text style={{ color: colors.foreground, fontFamily: "DMSans_600SemiBold", fontSize: 15 }}>{state.speaker.name}</Text>
    </View>
  );
}

function EmptyChat({ keyboardVisible }: { keyboardVisible: boolean }) {
  const colors = useChatColors();
  const chat = useCurrentChat();
  const reducedMotion = useReducedMotion();
  const [activeSpot, setActiveSpot] = useState(0);
  const accent = glowColorForChat(chat);
  const compact = keyboardVisible;
  const avatarSize = compact ? 80 : EMPTY_CHAT_AVATAR_SIZE;
  const screenRef = useRef<View>(null);
  const screenTapX = useSharedValue(-EMPTY_SCREEN_TAP_GLOW_SIZE / 2);
  const screenTapY = useSharedValue(-EMPTY_SCREEN_TAP_GLOW_SIZE / 2);
  const screenTapOpacity = useSharedValue(0);
  const screenTapScale = useSharedValue(0.7);

  const screenTapGlowMotion = useAnimatedStyle(() => ({
    opacity: screenTapOpacity.value,
    transform: [
      { translateX: screenTapX.value },
      { translateY: screenTapY.value },
      { scale: screenTapScale.value },
    ],
  }));

  const showScreenTapGlow = (event: GestureResponderEvent) => {
    if (reducedMotion) return;
    const { pageX, pageY } = event.nativeEvent;
    screenRef.current?.measureInWindow((left, top) => {
      screenTapX.value = pageX - left - EMPTY_SCREEN_TAP_GLOW_SIZE / 2;
      screenTapY.value = pageY - top - EMPTY_SCREEN_TAP_GLOW_SIZE / 2;
      screenTapScale.value = 0.7;
      screenTapOpacity.value = withSequence(
        withTiming(0.38, { duration: 100 }),
        withDelay(160, withTiming(0, { duration: 390 })),
      );
      screenTapScale.value = withTiming(1, {
        duration: 520,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      });
    });
  };

  useEffect(() => {
    setActiveSpot(0);
  }, [chat?.id]);

  useEffect(() => {
    if (keyboardVisible || reducedMotion) return;
    const timer = setInterval(() => {
      setActiveSpot((index) => (index + 1) % suggestionSpots.length);
      Haptics.selectionAsync().catch(() => {});
    }, EMPTY_SUGGESTION_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [chat?.id, keyboardVisible, reducedMotion]);

  const title =
    chat?.kind === "mate" && chat.mate
      ? `Hi, I'm ${chat.mate.name}. How can I help?`
      : chat?.kind === "group"
        ? `${chat.title}: ask anyone, or @mention a mate`
        : "How can I help you today?";

  return (
    <View ref={screenRef} style={{ flex: 1 }} onTouchStart={showScreenTapGlow}>
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}
      >
        <Glow
          color={accent}
          size={520}
          opacity={0.32}
          style={{
            left: "50%",
            top: "50%",
            transform: [{ translateX: -260 }, { translateY: -260 }],
          }}
        />
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: compact ? "flex-end" : "center",
          alignItems: "center",
          paddingHorizontal: 20,
          paddingVertical: compact ? 12 : 28,
        }}
        keyboardShouldPersistTaps="handled"
      >
      <View style={{ width: "100%", maxWidth: EMPTY_CHAT_WIDTH, gap: compact ? 12 : 16 }}>
        {!compact ? (
          <View style={{ alignItems: "center", gap: 12 }}>
            <View
              style={{
                width: avatarSize,
                height: avatarSize,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {chat?.kind === "group" ? (
                <GroupAvatar
                  gradients={chat.members.map((m) => m.gradient)}
                  shapes={chat.members.map((m) => m.shape)}
                  size={avatarSize}
                />
              ) : (
                <EmptyChatAvatar gradient={chat?.mate?.gradient} shape={chat?.mate?.shape} />
              )}
            </View>
            <Text
              accessibilityRole="header"
              style={{
                color: colors.foreground,
                fontSize: 26,
                fontFamily: "DMSans_600SemiBold",
                letterSpacing: -0.5,
                textAlign: "center",
                maxWidth: 300,
              }}
            >
              {title}
            </Text>
          </View>
        ) : (
          <View
            style={{
              width: "100%",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            {chat?.kind === "group" ? (
              <GroupAvatar
                gradients={chat.members.map((m) => m.gradient)}
                shapes={chat.members.map((m) => m.shape)}
                size={32}
              />
            ) : (
              <MateAvatar gradient={chat?.mate?.gradient} shape={chat?.mate?.shape} size={32} />
            )}
            <Text
              accessibilityRole="header"
              numberOfLines={2}
              style={{
                flexShrink: 1,
                color: colors.foreground,
                fontSize: 20,
                fontFamily: "DMSans_600SemiBold",
                letterSpacing: -0.4,
                textAlign: "left",
                maxWidth: 300,
              }}
            >
              {title}
            </Text>
          </View>
        )}

        {!compact && (
          <View style={{ minHeight: EMPTY_PROMPT_BLOCK_HEIGHT, justifyContent: "center" }}>
            <EmptyChatRotatingPrompt
              key={chat?.id ?? "chat"}
              index={activeSpot}
              colors={colors}
              accent={accent}
              reducedMotion={!!reducedMotion}
            />
          </View>
        )}
      </View>
      </ScrollView>
      <Animated.View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Animated.View
          style={[
            {
              position: "absolute",
              width: EMPTY_SCREEN_TAP_GLOW_SIZE,
              height: EMPTY_SCREEN_TAP_GLOW_SIZE,
            },
            screenTapGlowMotion,
          ]}
        >
          <Glow color={accent} size={EMPTY_SCREEN_TAP_GLOW_SIZE} opacity={0.6} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** Placeholder bubbles while a chat's messages load, so loading never looks like an empty chat. */
function MessagesLoading() {
  const colors = useChatColors();
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(0.55);
  useEffect(() => {
    if (reduceMotion) return;
    pulse.value = withRepeat(withTiming(1, { duration: 750, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [pulse, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const bubble = (width: `${number}%`, mine: boolean, height = 18) => (
    <View style={{ alignSelf: mine ? "flex-end" : "flex-start", width, height, borderRadius: 9, backgroundColor: colors.muted }} />
  );
  return (
    <Animated.View accessibilityLabel="Loading messages" style={[{ flex: 1, justifyContent: "flex-end", paddingHorizontal: 20, paddingBottom: 24, gap: 10 }, style]}>
      {bubble("46%", true, 36)}
      {bubble("82%", false)}
      {bubble("74%", false)}
      {bubble("52%", false)}
      <View style={{ height: 14 }} />
      {bubble("38%", true, 36)}
      {bubble("78%", false)}
      {bubble("60%", false)}
    </Animated.View>
  );
}

/** How far from the newest message (in points) before the scroll-to-bottom button shows. */
const AWAY_FROM_BOTTOM = 280;
/**
 * Space between messages, as padding inside each row rather than `gap` on the list: FlatList
 * estimates the rows it hasn't drawn from the rows it has measured, and a `gap` isn't part of any
 * row, so long chats came out thousands of pixels short and scrolling jumped as rows were drawn.
 */
const MESSAGE_GAP = 18;
const KEEP_POSITION = { minIndexForVisible: 0 };
const NO_PAGING = { hasMore: false, loading: false, known: false };
const noSubscribe = () => () => {};

/**
 * Older messages, loaded when the user scrolls to the top. Only after they've scrolled the chat
 * themselves: the list draws from the top before it settles at the newest message, which would
 * otherwise load a page on every open.
 */
function useEarlierMessages() {
  const sync = useContext(ChatSyncContext);
  const remoteId = useAuiState((state) => state.threadListItem.remoteId);
  const threadId = useAuiState((state) => state.threadListItem.id);
  const paging = useSyncExternalStore(sync?.paging.subscribe ?? noSubscribe, () => sync?.paging.get(remoteId) ?? NO_PAGING);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => setScrolled(false), [threadId]);
  const onUserScroll = useCallback(() => setScrolled(true), []);
  const history = useMemo(
    () => (sync && scrolled && (paging.hasMore || paging.loading) ? { hasMore: paging.hasMore, isLoadingMore: paging.loading, loadMore: () => sync.paging.loadMore(threadId) } : undefined),
    [sync, scrolled, paging, threadId],
  );
  return { history, loading: paging.loading, hasMore: paging.hasMore, known: paging.known, onUserScroll };
}

function EarlierLoading() {
  const colors = useChatColors();
  return <ActivityIndicator accessibilityLabel="Loading earlier messages" color={colors.mutedForeground} style={{ paddingBottom: 16 }} />;
}

/**
 * `topInset` and `bottomInset`: the floating header's and composer's heights, kept clear at the
 * ends of the list (and around the empty states). `onAway` reports whether the user has scrolled
 * up from the newest message.
 */
function ChatBody({
  keyboardVisible,
  loading,
  topInset,
  bottomInset,
  listRef,
  onAway,
  onContentSizeChange,
  onScrollBeginDrag,
  away,
}: {
  keyboardVisible: boolean;
  loading: boolean;
  topInset: number;
  bottomInset: number;
  listRef: React.RefObject<FlatList<any> | null>;
  onAway: (away: boolean) => void;
  onContentSizeChange: () => void;
  onScrollBeginDrag: () => void;
  away: boolean;
}) {
  const isEmpty = useAuiState((state) => state.thread.isEmpty);
  const isLoading = useAuiState((state) => state.thread.isLoading);
  const params = useLocalSearchParams<{ notificationChatId?: string; notificationRunId?: string; notificationMessageId?: string; notificationDeckId?: string; notificationComputerGoalId?: string }>();
  const router = useRouter();
  const switchingChat = !!params.notificationChatId;
  const targetRunId = !switchingChat && typeof params.notificationRunId === "string" ? params.notificationRunId : undefined;
  const targetMessageId = !switchingChat && typeof params.notificationMessageId === "string" ? params.notificationMessageId : undefined;
  const targetDeckId = !switchingChat && typeof params.notificationDeckId === "string" ? params.notificationDeckId : undefined;
  const targetComputerGoalId = !switchingChat && typeof params.notificationComputerGoalId === "string" ? params.notificationComputerGoalId : undefined;
  const targetKey = targetRunId ? `run:${targetRunId}` : targetMessageId ? `message:${targetMessageId}` : targetDeckId ? `deck:${targetDeckId}` : targetComputerGoalId ? `computer:${targetComputerGoalId}` : undefined;
  const targetMessageIndex = useAuiState((state) => targetRunId
    ? delegationMessageIndex(state.thread.messages, targetRunId)
    : notificationMessageIndex(state.thread.messages, { messageId: targetMessageId, deckId: targetDeckId, computerGoalId: targetComputerGoalId }));
  const messageCount = useAuiState((state) => state.thread.messages.length);
  const onScroll = useCallback(
    ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) =>
      onAway(contentSize.height - (contentOffset.y + layoutMeasurement.height) > AWAY_FROM_BOTTOM),
    [onAway],
  );
  useEffect(() => {
    if (isEmpty) onAway(false);
  }, [isEmpty, onAway]);
  // One row renderer for the life of the list: a new one each render redraws every message.
  const renderMessage = useCallback(
    () => (
      <View style={{ paddingBottom: MESSAGE_GAP }}>
        <ChatMessage />
      </View>
    ),
    [],
  );
  const earlier = useEarlierMessages();
  const lastTargetPage = useRef<{ targetKey: string; messageCount: number } | null>(null);
  useEffect(() => {
    if (!targetKey || isLoading || earlier.loading || !earlier.known) return;
    if (lastTargetPage.current?.targetKey !== targetKey) lastTargetPage.current = null;
    if (targetMessageIndex !== null) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToIndex({ index: targetMessageIndex, animated: true, viewPosition: 0.2 });
        router.setParams({ notificationRunId: undefined, notificationMessageId: undefined, notificationDeckId: undefined, notificationComputerGoalId: undefined });
      }, 80);
      return () => clearTimeout(timer);
    }
    if (earlier.hasMore) {
      if (!earlier.history) {
        earlier.onUserScroll();
        return;
      }
      if (lastTargetPage.current?.messageCount === messageCount) {
        const timer = setTimeout(() => {
          router.setParams({ notificationRunId: undefined, notificationMessageId: undefined, notificationDeckId: undefined, notificationComputerGoalId: undefined });
          listRef.current?.scrollToEnd({ animated: true });
        }, 300);
        return () => clearTimeout(timer);
      }
      lastTargetPage.current = { targetKey, messageCount };
      earlier.onUserScroll();
      earlier.history?.loadMore();
      return;
    }
    // The run may predate this chat's retained history. Keep the chat usable at its newest point.
    router.setParams({ notificationRunId: undefined, notificationMessageId: undefined, notificationDeckId: undefined, notificationComputerGoalId: undefined });
    listRef.current?.scrollToEnd({ animated: true });
  }, [earlier.hasMore, earlier.history, earlier.known, earlier.loading, earlier.onUserScroll, isLoading, messageCount, router, targetMessageIndex, targetKey]);
  const onDrag = useCallback(() => {
    earlier.onUserScroll();
    onScrollBeginDrag();
  }, [earlier.onUserScroll, onScrollBeginDrag]);
  const contentStyle = useMemo(
    () => ({
      width: "100%" as const,
      maxWidth: 768,
      alignSelf: "center" as const,
      paddingHorizontal: 12,
      paddingTop: topInset + 12,
      // The last row brings its own gap.
      paddingBottom: bottomInset + 16 - MESSAGE_GAP,
    }),
    [topInset, bottomInset],
  );
  return (
    <View style={{ flex: 1, minHeight: 0, paddingTop: isEmpty ? topInset : 0, paddingBottom: isEmpty ? bottomInset : 0 }}>
      {isEmpty && (loading || isLoading) ? (
        <MessagesLoading />
      ) : isEmpty ? (
        <EmptyChat keyboardVisible={keyboardVisible} />
      ) : (
        <ThreadPrimitive.MessagesFlatList
          ref={listRef}
          onScroll={onScroll}
          onContentSizeChange={onContentSizeChange}
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: true });
            setTimeout(() => listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.2 }), 250);
          }}
          onScrollBeginDrag={onDrag}
          history={earlier.history}
          ListHeaderComponent={earlier.loading ? EarlierLoading : undefined}
          scrollEventThrottle={64}
          autoScroll
          // Draw more of the chat than FlatList's defaults, so fewer rows are guessed at: message
          // heights vary a lot (a line of text, a rides card, a deck), so guesses are poor. Chats
          // open a page at a time, so this no longer means every message stays drawn.
          initialNumToRender={30}
          maxToRenderPerBatch={20}
          windowSize={21}
          // Holding the top message still while rows above it are drawn is for reading back. At the
          // bottom, auto-scroll keeps the latest message in view; with both on, they take turns
          // moving the list and it swings up and down as rows are measured.
          maintainVisibleContentPosition={away ? KEEP_POSITION : undefined}
          style={{ flex: 1 }}
          contentContainerStyle={contentStyle}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          {renderMessage}
        </ThreadPrimitive.MessagesFlatList>
      )}
    </View>
  );
}

function SendControl({
  canSend,
  onSend,
}: {
  canSend: boolean;
  onSend: () => void;
}) {
  const colors = useChatColors();
  return (
    <Pressable
      accessibilityLabel="Send message"
      accessibilityRole="button"
      accessibilityState={{ disabled: !canSend }}
      disabled={!canSend}
      onPress={onSend}
      style={{
        width: 38,
        height: 38,
        borderRadius: 999,
        backgroundColor: canSend ? colors.primary : colors.muted,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <ChatIcon
        name="send"
        color={canSend ? colors.primaryForeground : colors.mutedForeground}
        size={18}
      />
    </Pressable>
  );
}

function ComposerSurface({
  glass,
  children,
}: {
  glass: boolean;
  children: React.ReactNode;
}) {
  const colors = useChatColors();
  const style = {
    borderRadius: 28,
    borderCurve: "continuous" as const,
    backgroundColor: glass ? "transparent" : colors.composer,
  };
  return glass ? (
    <GlassView glassEffectStyle="regular" colorScheme="auto" style={style}>
      {children}
    </GlassView>
  ) : (
    <View style={style}>{children}</View>
  );
}

function ChatComposer() {
  const aui = useAui();
  const { getToken, userId } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const mates = useMates();
  const actions = useMateActions();
  const appsQuery = useConnectedMentionApps();
  const currentChat = useCurrentChat();
  const previousChatId = useRef(currentChat?.id);
  const leaderName = useLeaderName();
  const currentMateName =
    currentChat?.kind === "mate"
      ? currentChat.mate?.name ?? currentChat.title
      : currentChat?.kind === "group"
        ? currentChat.title
        : leaderName;
  const composerText = useAuiState((state) => state.composer.text);
  const canSend = useAuiState((state) => state.thread.composer.canSend);
  const running = useAuiState((state) => state.thread.isRunning);
  // A screen can open a chat with a message ready to send ("What do you know about me now?"): it
  // lands once the chat has switched (notificationChatId is cleared), and the user sends it.
  const router = useRouter();
  const { draft, notificationChatId } = useLocalSearchParams<{ draft?: string; notificationChatId?: string }>();
  useEffect(() => {
    if (!draft || notificationChatId) return;
    aui.composer.setText(draft);
    router.setParams({ draft: undefined });
  }, [aui, draft, notificationChatId, router]);
  const taggedCollaborator = useRef(false);
  const sawRunning = useRef(false);
  // Out of usage: the line above says until when; sending waits for the reset.
  const usage = useUsage();
  const outOfUsage = !!usage.data?.enforced && !!usage.data.blocked;
  const [selectedApp, setSelectedApp] = useState<AppConnection | null>(null);
  const [selectedMates, setSelectedMates] = useState<MateSummary[]>([]);
  const [selectedChief, setSelectedChief] = useState(false);
  useEffect(() => {
    if (previousChatId.current === currentChat?.id) return;
    previousChatId.current = currentChat?.id;
    setSelectedMates([]);
    setSelectedChief(false);
  }, [currentChat?.id]);
  // Picked from the @ menu: the next message always searches the web (sent as "@Web").
  const [searchOn, setSearchOn] = useState(false);
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const attachments = useAuiState((state) => state.composer.attachments);
  // Picked files still uploading; they join the composer's attachments once the server has them.
  const [uploads, setUploads] = useState<{ key: string; uri?: string; name: string; image: boolean }[]>([]);
  const slots = MAX_ATTACHMENTS - attachments.length - uploads.length;
  const [voiceStatus, setVoiceStatus] = useState<"listening" | "transcribing">("listening");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0.3);
  const voiceSessionRef = useRef<VoiceTranscriptionSession | null>(null);
  const originalTextRef = useRef("");

  const handleSelectPlusOption = (option: PlusMenuOption) => {
    setIsPlusMenuOpen(false);
    const prev = composerText.trim();
    if (option === "camera") {
      setIsCameraOpen(true);
    } else if (option === "photos") {
      void pickPhotos();
    } else if (option === "files") {
      void pickDocuments();
    }
  };

  /** Uploads as soon as something is picked, so pressing send never waits on the network. */
  const attach = async (prepare: () => Promise<UploadSource>, item: { uri?: string; name: string; image: boolean }) => {
    const key = `${Date.now()}-${Math.random()}`;
    setUploads((current) => [...current, { key, ...item }]);
    try {
      const uploaded = await uploadAttachment(await prepare(), getToken);
      await aui.composer.addAttachment({
        id: uploaded.id,
        name: uploaded.name,
        type: uploaded.contentType.startsWith("image/") ? "image" : "document",
        contentType: uploaded.contentType,
        content: [{ type: "text", text: `[Attached ${uploaded.name}]` }],
      });
    } catch (cause) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => { });
      Alert.alert("Couldn’t attach", cause instanceof Error ? cause.message : "Try again.");
    } finally {
      setUploads((current) => current.filter((upload) => upload.key !== key));
    }
  };

  const limitReached = () => {
    Alert.alert("Attachment limit", `You can attach up to ${MAX_ATTACHMENTS} files to a message.`);
  };

  const attachPhotos = (uris: string[]) => {
    if (slots <= 0) return limitReached();
    for (const uri of uris.slice(0, slots)) void attach(() => prepareImage(uri), { uri, name: "Photo", image: true });
  };

  // The system photo picker, as in Finora: runs out of process and needs no library permission.
  const pickPhotos = async () => {
    if (slots <= 0) return limitReached();
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: slots,
        quality: 1, // Re-encoded once in prepareImage.
      });
      if (!result.canceled) attachPhotos(result.assets.map((asset) => asset.uri));
    } catch {
      Alert.alert("Couldn’t open photos", "Try again.");
    }
  };

  const pickDocuments = async () => {
    if (slots <= 0) return limitReached();
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: DOCUMENT_TYPES, multiple: true, copyToCacheDirectory: true });
      if (result.canceled) return;
      for (const asset of result.assets.slice(0, slots)) {
        void attach(
          async () => ({ uri: asset.uri, name: asset.name, contentType: asset.mimeType ?? "application/octet-stream", size: asset.size }),
          { name: asset.name, image: false },
        );
      }
    } catch {
      Alert.alert("Couldn’t open files", "Try again.");
    }
  };

  const handleCameraCapture = (photo: { uri: string }) => attachPhotos([photo.uri]);

  // Phones record and transcribe through the API (Deepgram); the web build keeps Web Speech.
  const nativeVoice = Platform.OS !== "web";
  const stopVoiceRef = useRef<() => void>(() => {});
  const dictation = useDictation({ onLevel: setAudioLevel, onAutoStop: () => stopVoiceRef.current() });
  const dictationRef = useRef(dictation);
  dictationRef.current = dictation;
  /** Ends the current recording and returns what was said. */
  const finishVoice = async () => {
    if (nativeVoice) return dictation.stop();
    const session = voiceSessionRef.current;
    voiceSessionRef.current = null;
    return session ? (await session.stop()) || liveTranscript : liveTranscript;
  };

  useEffect(() => {
    return () => {
      if (voiceSessionRef.current) {
        voiceSessionRef.current.cancel();
        voiceSessionRef.current = null;
      }
      void dictationRef.current.cancel();
    };
  }, []);

  const startVoice = async () => {
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch { }
    originalTextRef.current = composerText;
    setLiveTranscript("");
    setAudioLevel(0.25);
    setVoiceStatus("listening");
    setIsVoiceActive(true);

    if (nativeVoice) {
      if (!(await dictation.start())) setIsVoiceActive(false);
      return;
    }
    const session = startVoiceTranscription({
      onInterim: (text) => {
        setLiveTranscript(text);
      },
      onAudioLevel: (level) => {
        setAudioLevel(level);
      },
      onError: (err) => {
        console.warn("Voice dictation error:", err);
      },
    });
    voiceSessionRef.current = session;
  };

  const stopVoice = async () => {
    setVoiceStatus("transcribing");
    const finalSpeech = await finishVoice();

    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch { }

    setIsVoiceActive(false);
    setVoiceStatus("listening");

    const spokenText = finalSpeech.trim();
    if (spokenText) {
      const prev = originalTextRef.current.trim();
      const updated = prev ? `${prev} ${spokenText}` : spokenText;
      aui.composer.setText(updated);
    }
    setLiveTranscript("");
  };

  stopVoiceRef.current = () => void stopVoice();

  const sendVoice = async () => {
    setVoiceStatus("transcribing");
    const finalSpeech = await finishVoice();

    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch { }

    setIsVoiceActive(false);
    setVoiceStatus("listening");

    const spokenText = finalSpeech.trim();
    if (spokenText) {
      const prev = originalTextRef.current.trim();
      const updated = prev ? `${prev} ${spokenText}` : spokenText;
      aui.composer.setText(updated);
      setTimeout(() => {
        markSendTapped();
        aui.composer.send();
      }, 50);
    }
    setLiveTranscript("");
  };

  const cancelVoice = () => {
    if (voiceSessionRef.current) {
      voiceSessionRef.current.cancel();
      voiceSessionRef.current = null;
    }
    if (nativeVoice) void dictation.cancel();
    setIsVoiceActive(false);
    setVoiceStatus("listening");
    setLiveTranscript("");
  };

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then((enabled) => {
      if (mounted) setReduceTransparency(enabled);
    });
    return () => {
      mounted = false;
    };
  }, []);
  const useGlass =
    Platform.OS === "ios" &&
    !reduceTransparency &&
    isLiquidGlassAvailable() &&
    isGlassEffectAPIAvailable();
  const sendMessage = () => {
    if (!canSend || uploads.length || outOfUsage) return;
    const tags = [
      ...selectedMates.map((mate) => mentionDraft("", mate.name, mate.id).trim()),
      selectedChief ? `@${CHIEF_OF_STAFF}` : null,
      selectedApp ? `@${selectedApp.name}` : null,
      searchOn ? "@Web" : null,
    ].filter(Boolean).join(" ");
    if (tags) {
      const text = composerText.trimEnd();
      aui.composer.setText(`${text}${text ? " " : ""}${tags}`);
    }
    if (currentChat?.kind === "mate" && /(?:^|\s)@\S/.test(`${composerText} ${tags}`)) taggedCollaborator.current = true;
    markSendTapped();
    aui.composer.send();
    setSelectedApp(null);
    setSelectedMates([]);
    setSelectedChief(false);
    setSearchOn(false);
  };
  useEffect(() => {
    const finished = collaboratorRefreshDue(sawRunning.current, running, taggedCollaborator.current);
    sawRunning.current = running;
    if (!finished) return;
    taggedCollaborator.current = false;
    void queryClient.invalidateQueries({ queryKey: ["chats", userId] });
  }, [queryClient, running, userId]);
  const mentionMatch = composerText.match(/(?:^|\s)@([^\s@]*)$/);
  const mentionQuery = mentionMatch?.[1]?.toLowerCase() ?? "";
  const mentionMates = mentionMatesForChat({
    kind: currentChat?.kind,
    primaryMateId: currentChat?.mate?.id ?? null,
    groupMembers: currentChat?.kind === "group" ? currentChat.members : [],
    ownedMates: mates.data?.mates ?? [],
    query: mentionQuery,
  });
  const mentionChief = showChiefOfStaff(currentChat?.kind, mentionQuery);
  const mentionApps = (appsQuery.data ?? []).filter((app) =>
    `${app.name} ${app.slug}`.toLowerCase().includes(mentionQuery),
  ).slice(0, 6);
  // "Web search" leads the @ menu while the typed word could still be it.
  const mentionWeb = !searchOn && ("web search".includes(mentionQuery) || "search".startsWith(mentionQuery));
  const collaborators = currentChat?.kind === "mate" ? currentChat.collaborators ?? [] : [];
  const selectMate = (mate: MateSummary) => {
    aui.composer.setText(webSearchDraft(composerText));
    setSelectedMates((current) => current.some((item) => item.id === mate.id) ? current : [...current, mate]);
  };
  const selectChief = () => {
    aui.composer.setText(webSearchDraft(composerText));
    setSelectedChief(true);
  };
  const collaboratorRemoval = useRef(Promise.resolve());
  const removeCollaborator = (mateId: string) => {
    if (!currentChat) return;
    const chatId = currentChat.id;
    collaboratorRemoval.current = collaboratorRemoval.current.catch(() => undefined).then(async () => {
      const key = ["chats", userId] as const;
      const previous = queryClient.getQueryData<ChatSummary[]>(key);
      const listed = previous?.find((row) => row.id === chatId)?.collaborators ?? collaborators;
      const mateIds = listed.filter((mate) => mate.id !== mateId).map((mate) => mate.id);
      queryClient.setQueryData<ChatSummary[]>(key, (rows) => rows?.map((row) => row.id === chatId ? { ...row, collaborators: (row.collaborators ?? []).filter((mate) => mate.id !== mateId) } : row));
      try {
        await actions.setCollaborators.mutateAsync({ chatId, mateIds });
      } catch {
        queryClient.setQueryData(key, previous);
        toast.show({ message: "Couldn’t remove that mate.", tone: "error" });
      }
    });
  };
  const [stopError, setStopError] = useState<string | null>(null);
  const colors = useChatColors();
  return (
    <View style={{ width: "100%", maxWidth: 792, alignSelf: "center" }}>
      {collaborators.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingHorizontal: 4, paddingBottom: 8 }}>
          {collaborators.map((mate) => (
            <Pressable key={mate.id} accessibilityRole="button" accessibilityLabel={`Remove ${mate.name} from this chat`} onPress={() => removeCollaborator(mate.id)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 4, paddingRight: 8, paddingVertical: 4, borderRadius: 16, backgroundColor: colors.muted }}>
              <MateAvatar gradient={mate.gradient} shape={mate.shape} size={22} still />
              <Text style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13 }}>{mate.name}</Text>
              <ChatIcon name="close" color={colors.mutedForeground} size={14} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      {mentionMatch && (mentionWeb || mentionChief || appsQuery.data || mentionMates.length > 0) && (
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: (collaborators.length ? 112 : 72) + (selectedMates.length || selectedChief || selectedApp || searchOn ? 38 : 0),
            zIndex: 20,
            maxHeight: 300,
            padding: 8,
            borderRadius: 20,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
            backgroundColor: colors.background,
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.12)",
          }}
        >
          {mentionWeb || mentionChief || mentionApps.length || mentionMates.length ? (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              style={{ maxHeight: 284 }}
            >
              {currentChat?.kind === "mate" && mentionMates.length > 0 && (
                <Text style={{ paddingHorizontal: 10, paddingVertical: 8, color: colors.mutedForeground, fontFamily: "DMSans_400Regular", fontSize: 12, lineHeight: 16 }}>
                  Mentioning a mate shares this conversation with them.
                </Text>
              )}
              {mentionWeb && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Search the web"
                  onPress={() => {
                    aui.composer.setText(webSearchDraft(composerText));
                    setSearchOn(true);
                  }}
                  style={({ pressed }) => ({
                    minHeight: 52,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingHorizontal: 10,
                    borderRadius: 14,
                    backgroundColor: pressed ? colors.muted : "transparent",
                  })}
                >
                  <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.muted }}>
                    <ChatIcon name="globe" color={colors.foreground} size={19} />
                  </View>
                  <View>
                    <Text style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 15 }}>Web search</Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>Look it up on the web</Text>
                  </View>
                </Pressable>
              )}
              {mentionChief && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Ask Chief of Staff"
                  onPress={selectChief}
                  style={({ pressed }) => ({
                    minHeight: 52,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingHorizontal: 10,
                    borderRadius: 14,
                    backgroundColor: pressed ? colors.muted : "transparent",
                  })}
                >
                  <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.muted }}>
                    <ChatIcon name="sparkles" color={colors.foreground} size={18} />
                  </View>
                  <View>
                    <Text style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 15 }}>Chief of Staff</Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>Ask the mates in this chat</Text>
                  </View>
                </Pressable>
              )}
              {mentionMates.map((mate) => (
                <Pressable
                  key={mate.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Ask ${mate.name}`}
                  onPress={() => selectMate(mate)}
                  style={({ pressed }) => ({
                    minHeight: 52,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingHorizontal: 10,
                    borderRadius: 14,
                    backgroundColor: pressed ? colors.muted : "transparent",
                  })}
                >
                  <MateAvatar gradient={mate.gradient} shape={mate.shape} size={34} still />
                  <Text style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 15 }}>{mate.name}</Text>
                </Pressable>
              ))}
              {mentionApps.map((app) => (
                <Pressable
                  key={app.slug}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${app.name}`}
                  onPress={() => {
                    const at = composerText.lastIndexOf("@");
                    const prefix = composerText.slice(0, at).trimEnd();
                    aui.composer.setText(prefix ? `${prefix} ` : "");
                    setSelectedApp(app);
                  }}
                  style={({ pressed }) => ({
                    minHeight: 52,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingHorizontal: 10,
                    borderRadius: 14,
                    backgroundColor: pressed ? colors.muted : "transparent",
                  })}
                >
                  <AppLogo name={app.name} logo={app.logo} size={34} />
                  <Text style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 15 }}>
                    {app.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : (
            <Text style={{ padding: 12, color: colors.mutedForeground, fontSize: 14 }}>
              No mates or connected apps match “{mentionMatch[1]}”.
            </Text>
          )}
        </View>
      )}
      <ComposerCameraSheet
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={handleCameraCapture}
        colors={colors}
      />
      <ComposerPlusMenu
        isOpen={isPlusMenuOpen}
        useGlass={useGlass}
        colors={colors}
        onSelect={handleSelectPlusOption}
        onClose={() => setIsPlusMenuOpen(false)}
      />
      <ComposerSurface glass={useGlass}>
        {isVoiceActive ? (
          <View
            style={{
              width: "100%",
              flexDirection: "row",
              alignItems: "center",
              minHeight: 52,
              paddingHorizontal: 8,
              paddingVertical: 6,
              borderRadius: 28,
              borderCurve: "continuous",
              borderWidth: useGlass ? 0 : 1,
              borderColor: colors.border,
              backgroundColor: "transparent",
            }}
          >
            <VoiceDictationBar
              status={voiceStatus}
              transcript={liveTranscript}
              audioLevel={audioLevel}
              colors={colors}
              onStop={stopVoice}
              onSend={sendVoice}
              onCancel={cancelVoice}
            />
          </View>
        ) : (
          <ComposerPrimitive.Root
            style={{
              width: "100%",
              gap: 8,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 28,
              borderCurve: "continuous",
              borderWidth: useGlass ? 0 : 1,
              borderColor: colors.border,
              backgroundColor: "transparent",
            }}
          >
            {/* A picked app (@) or web search gets its own strip, like attachments, so the text keeps the full width. */}
            {(selectedApp || searchOn) && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingHorizontal: 2 }}>
                {selectedApp && (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      paddingLeft: 2,
                      paddingRight: 8,
                      paddingVertical: 4,
                      borderRadius: 18,
                      backgroundColor: "transparent",
                    }}
                  >
                    <AppLogo name={selectedApp.name} logo={selectedApp.logo} size={28} />
                    <Text
                      numberOfLines={1}
                      style={{
                        maxWidth: 90,
                        color: colors.foreground,
                        fontFamily: "DMSans_500Medium",
                        fontSize: 13,
                      }}
                    >
                      {selectedApp.name}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${selectedApp.name}`}
                      hitSlop={6}
                      onPress={() => setSelectedApp(null)}
                    >
                      <Text style={{ color: colors.mutedForeground, fontSize: 18, lineHeight: 20 }}>×</Text>
                    </Pressable>
                  </View>
                )}
                {searchOn && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingLeft: 8, paddingRight: 8, paddingVertical: 5, borderRadius: 16, backgroundColor: colors.muted }}>
                    <ChatIcon name="globe" color={colors.foreground} size={15} />
                    <Text style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13 }}>Search</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Turn off web search" hitSlop={6} onPress={() => setSearchOn(false)}>
                      <Text style={{ color: colors.mutedForeground, fontSize: 18, lineHeight: 20 }}>×</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}
            {/* Attachments get their own strip so the input row keeps its full width. */}
            {(attachments.length > 0 || uploads.length > 0) && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 4, paddingHorizontal: 2 }}
              >
                {attachments.map((attachment) => (
                  <ComposerAttachmentChip
                    key={attachment.id}
                    id={attachment.id}
                    name={attachment.name}
                    image={attachment.type === "image"}
                    colors={colors}
                    onRemove={() => void aui.composer.attachment({ id: attachment.id }).remove()}
                  />
                ))}
                {uploads.map((upload) => (
                  <ComposerAttachmentChip key={upload.key} uri={upload.uri} name={upload.name} image={upload.image} uploading colors={colors} />
                ))}
              </ScrollView>
            )}
            {(selectedMates.length > 0 || selectedChief || selectedApp || searchOn) && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 6, paddingHorizontal: 4, paddingTop: 2 }}
              >
                {selectedMates.map((mate) => (
                  <View key={mate.id} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 5, paddingRight: 5, paddingVertical: 4, borderRadius: 16, backgroundColor: colors.muted }}>
                    <MateAvatar gradient={mate.gradient} shape={mate.shape} size={20} still />
                    <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13, maxWidth: 130 }}>{mate.name}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${mate.name} from draft`} hitSlop={8} onPress={() => setSelectedMates((current) => current.filter((item) => item.id !== mate.id))} style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
                      <ChatIcon name="close" color={colors.mutedForeground} size={14} />
                    </Pressable>
                  </View>
                ))}
                {selectedChief && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 16, backgroundColor: colors.muted }}>
                    <ChatIcon name="sparkles" color={colors.foreground} size={16} />
                    <Text style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13 }}>Chief of Staff</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Remove Chief of Staff from draft" hitSlop={8} onPress={() => setSelectedChief(false)} style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
                      <ChatIcon name="close" color={colors.mutedForeground} size={14} />
                    </Pressable>
                  </View>
                )}
                {selectedApp && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 5, paddingRight: 5, paddingVertical: 4, borderRadius: 16, backgroundColor: colors.muted }}>
                    <AppLogo name={selectedApp.name} logo={selectedApp.logo} size={20} />
                    <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13, maxWidth: 130 }}>{selectedApp.name}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${selectedApp.name} from draft`} hitSlop={8} onPress={() => setSelectedApp(null)} style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
                      <ChatIcon name="close" color={colors.mutedForeground} size={14} />
                    </Pressable>
                  </View>
                )}
                {searchOn && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 16, backgroundColor: colors.muted }}>
                    <ChatIcon name="globe" color={colors.foreground} size={16} />
                    <Text style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13 }}>Web Search</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Turn off web search" hitSlop={8} onPress={() => setSearchOn(false)} style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
                      <ChatIcon name="close" color={colors.mutedForeground} size={14} />
                    </Pressable>
                  </View>
                )}
              </ScrollView>
            )}
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
              <Pressable
                accessibilityLabel={isPlusMenuOpen ? "Close options" : "More options"}
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => { });
                  setIsPlusMenuOpen((prev) => !prev);
                }}
                style={({ pressed }) => ({
                  width: 38,
                  height: 38,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 19,
                  opacity: pressed ? 0.7 : 1,
                  transform: [
                    { scale: pressed ? 0.94 : 1 },
                    { rotate: isPlusMenuOpen ? "45deg" : "0deg" },
                  ],
                })}
              >
                <ChatIcon name="add" color={colors.foreground} size={23} />
              </Pressable>
              {/* Grows with its content between min and max height; no height state per keystroke. */}
              <ComposerTextInput
                concealMentionIds
                maxLength={8000}
                multiline
                blurOnSubmit={false}
                onSubmitWeb={sendMessage}
                placeholder={searchOn ? "Search the web…" : selectedApp ? `Ask ${selectedApp.name}…` : `Ask ${currentMateName}…`}
                placeholderTextColor={colors.mutedForeground}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 42,
                  maxHeight: 132,
                  paddingHorizontal: 4,
                  paddingVertical: 8,
                  color: colors.foreground,
                  fontFamily: "DMSans_400Regular",
                  fontSize: 17,
                  lineHeight: 22,
                  textAlignVertical: "center",
                }}
              />
              <Pressable
                accessibilityLabel="Voice dictation"
                accessibilityRole="button"
                hitSlop={8}
                onPress={startVoice}
                style={({ pressed }) => ({
                  width: 38,
                  height: 38,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 19,
                  opacity: pressed ? 0.7 : 1,
                  transform: [{ scale: pressed ? 0.94 : 1 }],
                })}
              >
                <ChatIcon name="mic" color={colors.foreground} size={21} />
              </Pressable>
              <AuiIf condition={(state) => !state.thread.isRunning}>
                <SendControl canSend={canSend && !uploads.length && !outOfUsage} onSend={sendMessage} />
              </AuiIf>
              <AuiIf condition={(state) => state.thread.isRunning}>
                <Pressable
                  accessibilityLabel="Stop response"
                  accessibilityRole="button"
                  onPress={() => {
                    // Stop on screen at once; the server is told in the background (and the run's
                    // own client cancels it too). A failure only means the server may finish it.
                    const id = aui.threadListItem.getState().remoteId;
                    if (id) void cancelBackgroundChat(getToken, id).catch(() => setStopError("Couldn’t reach the server to stop it. It may still finish."));
                    aui.thread.cancelRun();
                    setStopError(null);
                  }}
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 999,
                    backgroundColor: colors.foreground,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ChatIcon name="stop" color={colors.background} size={15} />
                </Pressable>
              </AuiIf>
            </View>
            {stopError && <Text style={{ color: colors.destructive, fontSize: 12 }}>{stopError}</Text>}
          </ComposerPrimitive.Root>
        )}
      </ComposerSurface>
    </View>
  );
}

function ChatDrawer({
  onClose,
}: {
  onClose: () => void;
}) {
  const colors = useChatColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const menuItems = [
    { label: "Feed", icon: "feed", href: "/feed" },
    // Ideas is hidden from the menu for now; the screen and its route stay in place.
    { label: "Routines", icon: "tasks", href: "/tasks" },
    { label: "Apps", icon: "connections", href: "/connections" },
  ] as const;

  const close = () => onClose();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingTop: insets.top + 10,
        paddingHorizontal: 24,
        paddingBottom: insets.bottom + 18,
      }}
    >
      <View
        style={{
          height: 54,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 12,
        }}
      >
        <Text
          style={{
            color: colors.foreground,
            fontFamily: "DMSans_700Bold",
            fontSize: 23,
            letterSpacing: -0.5,
          }}
        >
          Mates
        </Text>
      </View>

      <View style={{ gap: 2, paddingTop: 4, paddingBottom: 22 }}>
        {menuItems.map((item) => (
          <Pressable
            key={item.label}
            accessibilityRole="button"
            onPress={() => {
              close();
              router.push(item.href);
            }}
            style={({ pressed }) => ({
              minHeight: 58,
              flexDirection: "row",
              alignItems: "center",
              gap: 16,
              borderRadius: 15,
              backgroundColor: pressed ? colors.muted : "transparent",
            })}
          >
            <ChatIcon
              name={item.icon}
              color={colors.foreground}
              size={24}
            />
            <Text
              style={{
                color: colors.foreground,
                fontFamily: "DMSans_600SemiBold",
                fontSize: 18,
              }}
            >
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={{ flex: 1 }} />
      {/* Grouped so their Liquid Glass merges on iOS 26, as in the chat header. */}
      <GlassContainer
        spacing={12}
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          paddingTop: 16,
        }}
      >
        <LiquidGlassButton
          accessibilityLabel="Settings"
          size={48}
          onPress={() => {
            close();
            router.push("/settings");
          }}
        >
          <ChatIcon name="settings" color={colors.foreground} size={24} />
        </LiquidGlassButton>
      </GlassContainer>
    </View>
  );
}

/** The open chat's mate (or group), tappable to edit them. */
function ChatTitle({ maxWidth = 230 }: { maxWidth?: number }) {
  const colors = useChatColors();
  const router = useRouter();
  const chat = useCurrentChat();
  const leaderName = useLeaderName();
  // A chat the list hasn't caught up with yet shows its own title, not the lead's name.
  const threadTitle = useThreadTitle();
  const name = chat?.kind === "mate" ? chat.mate?.name ?? chat.title : chat?.kind === "group" ? chat.title : !chat && threadTitle ? threadTitle : leaderName;
  const profile =
    chat?.kind === "mate" && chat.mate ? `/mate/${chat.mate.id}` : chat?.kind === "group" ? `/group/${chat.id}` : null;
  // A glass capsule like the menu and call buttons beside it, so the name stays legible over
  // messages scrolling underneath. Same fallbacks: blur, then solid (Android, Reduce Transparency).
  return (
    <LiquidGlassButton
      pill
      accessibilityRole={profile ? "button" : "header"}
      accessibilityLabel={profile ? `${name}, view profile` : name}
      disabled={!profile}
      onPress={() => profile && router.push(profile as never)}
      style={{ maxWidth }}
    >
      {chat?.kind === "group" ? (
        <GroupAvatar gradients={chat.members.map((m) => m.gradient)} shapes={chat.members.map((m) => m.shape)} size={28} />
      ) : (
        <MateAvatar gradient={chat?.mate?.gradient} shape={chat?.mate?.shape} size={28} still />
      )}
      <View style={{ flexShrink: 1, marginLeft: 8 }}>
        <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: "DMSans_600SemiBold", fontSize: chat?.kind === "group" ? 15 : 16, letterSpacing: -0.2 }}>{name}</Text>
        {chat?.kind === "group" && <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontFamily: "DMSans_400Regular", fontSize: 11, marginTop: -1 }}>{chat.members.length} mates</Text>}
      </View>
    </LiquidGlassButton>
  );
}

/**
 * The top fade behind the floating header: solid under the status bar, then easing to clear just
 * below the buttons, so messages dissolve as they scroll up instead of meeting a hard edge.
 */
function TopFade({ height, solid }: { height: number; solid: number }) {
  const colors = useChatColors();
  const fadeHeight = Math.max(0, height - solid);
  return (
    <>
      <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: solid, backgroundColor: colors.background }} />
      {fadeHeight > 0 && (
        <SVG src={`<svg pointer-events="none"><defs><linearGradient id="chat-top-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(1)}"></stop><stop offset="0.45" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(0.72)}"></stop><stop offset="1" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(0)}"></stop></linearGradient></defs><rect width="100%" height="${escapeSvgAttribute(fadeHeight)}" fill="url(#chat-top-fade)"></rect></svg>`} width="100%" height={fadeHeight} style={{ position: "absolute", top: solid, left: 0, right: 0 }} accessible={false} />
      )}
    </>
  );
}

/**
 * The bottom fade behind the floating composer: clear where messages are still being read,
 * deepening behind the composer, so text slips softly underneath it rather than ending at an edge.
 * It fills the composer's area and reaches a little above it.
 */
function BottomFade() {
  const colors = useChatColors();
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: -28, bottom: 0 }}>
      <SVG src={`<svg><defs><linearGradient id="chat-bottom-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(0)}"></stop><stop offset="0.35" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(0.72)}"></stop><stop offset="0.7" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(0.9)}"></stop><stop offset="1" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(1)}"></stop></linearGradient></defs><rect width="100%" height="100%" fill="url(#chat-bottom-fade)"></rect></svg>`} width="100%" height="100%" accessible={false} />
    </View>
  );
}

/** A small glass arrow above the composer once the user has scrolled up; it eases in and out. */
function ScrollToBottom({ visible, bottom, onPress }: { visible: boolean; bottom: number; onPress: () => void }) {
  const colors = useChatColors();
  const { isDark } = useTheme();
  const reduced = useReducedMotion();
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = reduced ? (visible ? 1 : 0) : withTiming(visible ? 1 : 0, { duration: visible ? 220 : 160 });
  }, [visible, reduced, shown]);
  // No opacity here: iOS glass and blur don't draw under a parent with alpha below 1, which left only
  // the arrow showing. The button scales and rises in instead; hidden, it's shrunk away.
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - shown.value) * 10 }, { scale: 0.01 + shown.value * 0.99 }] }));
  return (
    <Animated.View
      pointerEvents={visible ? "box-none" : "none"}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      style={[{ position: "absolute", bottom, left: 0, right: 0, alignItems: "center", zIndex: 3 }, style]}
    >
      {/* A light tint, hairline edge and soft shadow, so it reads over the near-solid fade behind it. */}
      <View
        style={{
          borderRadius: 22,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(0, 0, 0, 0.08)",
          boxShadow: isDark ? "0 4px 14px rgba(0, 0, 0, 0.45)" : "0 4px 14px rgba(0, 0, 0, 0.12)",
        }}
      >
        <LiquidGlassButton
          testID="chat-scroll-to-latest"
          accessibilityLabel="Scroll to the newest message"
          disabled={!visible}
          size={44}
          tintColor={isDark ? "rgba(39, 39, 42, 0.55)" : "rgba(255, 255, 255, 0.7)"}
          onPress={onPress}
        >
          <ChatIcon name="arrowDown" color={colors.foreground} size={18} />
        </LiquidGlassButton>
      </View>
    </Animated.View>
  );
}

/** Header buttons are 40pt with an 8pt gap; the title stays centred, clear of the wider side. */
const HEADER_BUTTON = 40;

function ChatHeader({ onBackToInbox }: { onBackToInbox: () => void }) {
  const colors = useChatColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const computer = useComputer();
  const rightWidth = computer.available ? HEADER_BUTTON * 2 + 8 : HEADER_BUTTON;
  const titleWidth = Math.min(210, width - 2 * (16 + rightWidth + 8));
  return (
    <>
      <View
        style={{
          height: insets.top + 64,
          paddingTop: insets.top + 8,
          paddingHorizontal: 16,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <LiquidGlassButton accessibilityLabel="Back to chats" onPress={onBackToInbox}>
          <ChatIcon name="chevronLeft" color={colors.foreground} size={24} />
        </LiquidGlassButton>
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: insets.top + 8,
            height: 40,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ChatTitle maxWidth={titleWidth} />
        </View>
        <GlassContainer
          spacing={8}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
          }}
        >
          {computer.available && (
            <LiquidGlassButton
              accessibilityLabel={computer.working ? `Computer, ${computer.driver?.name ?? "a mate"} is working` : computer.needsYou ? "Computer, needs you" : "Computer"}
              onPress={() => router.push("/computer" as any)}
            >
              <ChatIcon name="computer" color={colors.foreground} size={24} />
              {(computer.working || computer.needsYou) && (
                <View pointerEvents="none" style={{ position: "absolute", top: 6, right: 6 }}>
                  <PulseDot color={computer.needsYou ? NEEDS_YOU : computer.driver?.color ?? colors.foreground} size={8} />
                </View>
              )}
            </LiquidGlassButton>
          )}
          <LiquidGlassButton
            accessibilityLabel="Call"
            onPress={() => router.push("/call" as any)}
          >
            <ChatIcon name="call" color={colors.foreground} size={24} />
          </LiquidGlassButton>
        </GlassContainer>
      </View>
    </>
  );
}

/**
 * The chat slides aside at full size like a card, as in ChatGPT: its corners round to match the
 * phone's own screen corners as the drawer opens, with a soft shadow where it meets the menu.
 * Driven by drawer progress, so it tracks the finger frame by frame on the UI thread.
 */
function DrawerPushedContent({ children }: { children: React.ReactNode }) {
  const colors = useChatColors();
  const { isDark } = useTheme();
  const progress = useDrawerProgress();
  const insets = useSafeAreaInsets();
  // React Native can't read the display's corner radius: Face ID iPhones are ~44pt, Home-button
  // iPhones are square, and Android varies, so it gets a neutral radius.
  const corner = Platform.OS === "ios" ? (insets.bottom > 0 ? 44 : 0) : 24;
  const rounded = useAnimatedStyle(() => ({ borderRadius: interpolate(progress.get(), [0, 1], [0, corner]) }));
  return (
    // The shadow lives on an outer layer: the inner one clips to the corners and would cut it off.
    // A wide soft haze plus a tight edge, as ChatGPT's card casts onto its menu; stronger in dark
    // mode, where a light shadow would vanish.
    <Animated.View
      style={[
        {
          flex: 1,
          borderCurve: "continuous",
          backgroundColor: colors.background,
          boxShadow: isDark
            ? "-16px 0 48px rgba(0,0,0,0.6), -1px 0 4px rgba(0,0,0,0.4)"
            : "-16px 0 48px rgba(0,0,0,0.14), -1px 0 6px rgba(0,0,0,0.06)",
        },
        rounded,
      ]}
    >
      <Animated.View style={[{ flex: 1, overflow: "hidden", borderCurve: "continuous" }, rounded]}>{children}</Animated.View>
    </Animated.View>
  );
}

/** Notifications open their target conversation while normal launches land on the inbox. */
function useNotificationChat() {
  const aui = useAui();
  const router = useRouter();
  const { notificationChatId } = useLocalSearchParams<{ notificationChatId?: string }>();
  const remoteId = useAuiState((state) => state.threadListItem.remoteId);
  const chats = useChats();

  useEffect(() => {
    if (!notificationChatId || !chats.data?.some((chat) => chat.id === notificationChatId)) return;
    let cancelled = false;
    void (async () => {
      try {
        if (remoteId !== notificationChatId) await aui.threads.switchToThread(notificationChatId);
        if (!cancelled) router.setParams({ notificationChatId: undefined });
      } catch {
        if (!cancelled) Alert.alert("Couldn’t open chat", "Tap the notification again to retry.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [aui, chats.data, notificationChatId, remoteId, router]);
}

export function ChatThread() {
  const { getToken } = useAuth();
  const chatId = useAuiState((state) => state.threadListItem.remoteId);
  useFocusEffect(useCallback(() => {
    if (!chatId) return;
    const refresh = () => {
      if (AppState.currentState === "active") void runRequest(getToken, `chats/${encodeURIComponent(chatId)}/watching`, {}).catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, 15_000);
    const appState = AppState.addEventListener("change", (state) => { if (state === "active") refresh(); });
    return () => { clearInterval(timer); appState.remove(); };
  }, [chatId, getToken]));
  const colors = useChatColors();
  const { isDark } = useTheme();
  useNotificationChat();
  const router = useRouter();
  const { notificationChatId } = useLocalSearchParams<{ notificationChatId?: string }>();
  const { width } = useWindowDimensions();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showInbox, setShowInbox] = useState(true);
  useEffect(() => {
    if (notificationChatId) setShowInbox(false);
  }, [notificationChatId]);
  return (
    <Drawer
      open={drawerOpen}
      onOpen={() => {
        Haptics.selectionAsync().catch(() => { });
        setDrawerOpen(true);
      }}
      onClose={() => setDrawerOpen(false)}
      // "back": the menu stays still underneath and the chat card slides over it, so the card's
      // shadow falls on the menu. With "slide" the menu is drawn on top and hides that shadow.
      drawerType="back"
      drawerStyle={{ width: Math.min(width * 0.82, 380), backgroundColor: colors.background }}
      // No dimming in light mode, so the chat stays bright as in ChatGPT; the overlay still takes
      // the tap that closes the drawer. Dark mode keeps a faint dim so the edge isn't harsh.
      overlayStyle={{ backgroundColor: isDark ? "rgba(0,0,0,0.12)" : "transparent" }}
      // Open from anywhere on the left side, not only the edge; a short drag is still a scroll.
      swipeEdgeWidth={width * 0.4}
      swipeMinDistance={24}
      renderDrawerContent={() => <ChatDrawer onClose={() => setDrawerOpen(false)} />}
    >
      <DrawerPushedContent>
        {showInbox ? (
          <ChatInbox
            drawerOpen={drawerOpen}
            onOpenMenu={() => setDrawerOpen(true)}
            onNewChat={() => router.push("/new-mate")}
            onSelectChat={() => setShowInbox(false)}
          />
        ) : (
          <ChatScreen onBackToInbox={() => setShowInbox(true)} />
        )}
      </DrawerPushedContent>
    </Drawer>
  );
}

function ChatInbox({ drawerOpen, onOpenMenu, onNewChat, onSelectChat }: { drawerOpen: boolean; onOpenMenu: () => void; onNewChat: () => void; onSelectChat: () => void }) {
  const colors = useChatColors();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const nativeSearch = process.env.EXPO_OS === "ios" && Number.parseInt(String(Platform.Version).split(".")[0]!, 10) >= 26;
  useEffect(() => {
    if (drawerOpen) setQuery("");
  }, [drawerOpen]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: nativeSearch ? insets.top + 44 : insets.top + 8, paddingBottom: nativeSearch ? 0 : insets.bottom + 8 }}>
      {nativeSearch ? (
        <>
          <Stack.Screen options={{
            headerShown: !drawerOpen,
            title: "",
            headerTransparent: true,
            headerStyle: { backgroundColor: "transparent" },
            headerShadowVisible: false,
            headerLeft: () => null,
            headerRight: () => null,
          }} />
          {!drawerOpen && (
            <>
              <View style={{ position: "absolute", top: insets.top, left: 0, right: 0, height: 44, zIndex: 2, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="Open menu" onPress={onOpenMenu} hitSlop={8} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}>
                  <ChatIcon name="menu" color={colors.foreground} size={24} />
                </Pressable>
                <Text accessibilityRole="header" style={{ color: colors.foreground, fontFamily: "DMSans_700Bold", fontSize: 17 }}>Chats</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="New mate or group" onPress={onNewChat} hitSlop={8} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}>
                  <ChatIcon name="addUser" color={colors.foreground} size={22} />
                </Pressable>
              </View>
              <Stack.Toolbar placement="bottom">
                <Stack.Toolbar.SearchBarSlot />
              </Stack.Toolbar>
              <Stack.SearchBar placeholder="Search chats" onChangeText={(event) => setQuery(event.nativeEvent.text)} allowToolbarIntegration />
            </>
          )}
        </>
      ) : (
        <>
          <View style={{ height: 54, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 6 }}>
            <LiquidGlassButton accessibilityLabel="Open menu" onPress={onOpenMenu}>
              <ChatIcon name="menu" color={colors.foreground} size={24} />
            </LiquidGlassButton>
            <Text accessibilityRole="header" style={{ color: colors.foreground, fontFamily: "DMSans_700Bold", fontSize: 22, letterSpacing: -0.4 }}>Chats</Text>
            <LiquidGlassButton accessibilityLabel="New mate or group" onPress={onNewChat}>
              <ChatIcon name="addUser" color={colors.foreground} size={22} />
            </LiquidGlassButton>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 9, marginHorizontal: 18, marginBottom: 12, paddingHorizontal: 14, height: 44, borderRadius: 16, backgroundColor: colors.muted }}>
            <ChatIcon name="search" color={colors.mutedForeground} size={19} />
            <TextInput value={query} onChangeText={setQuery} placeholder="Search chats" placeholderTextColor={colors.mutedForeground} returnKeyType="search" style={{ flex: 1, color: colors.foreground, fontFamily: "DMSans_400Regular", fontSize: 15, paddingVertical: 0 }} />
            {!!query && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery("")}><ChatIcon name="close" color={colors.mutedForeground} size={18} /></Pressable>}
          </View>
        </>
      )}
      <View style={{ flex: 1, paddingHorizontal: 14 }}>
        <MatesList open query={query} colors={colors} onSelect={onSelectChat} />
      </View>
    </View>
  );
}

function ChatScreen({ onBackToInbox }: { onBackToInbox: () => void }) {
  const colors = useChatColors();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const activeThreadId = useAuiState((state) => state.threadListItem.remoteId);
  const messageCount = useAuiState((state) => state.thread.messages.length);
  const threadLoading = useAuiState((state) => state.thread.isLoading);
  const params = useLocalSearchParams<{ notificationRunId?: string; notificationMessageId?: string; notificationDeckId?: string; notificationComputerGoalId?: string }>();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(insets.top + 64);
  const [composerHeight, setComposerHeight] = useState(insets.bottom + 72);
  const listRef = useRef<FlatList<any>>(null);
  const [away, setAway] = useState(false);
  const onAway = useCallback((value: boolean) => setAway((current) => (current === value ? current : value)), []);
  // "Scroll to bottom" first lands where FlatList estimates the end is; the rows drawn there then
  // change the real height. For a moment after the tap, follow the content to its true end, unless
  // the user starts scrolling themselves.
  const settleUntil = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialSettleUntil = useRef(Date.now() + 5000);
  const initialScrollThread = useRef<string | null>(null);
  const scrollToBottom = useCallback(() => {
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleUntil.current = Date.now() + 1500;
    listRef.current?.scrollToEnd({ animated: !reducedMotion });
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      if (Date.now() < settleUntil.current) listRef.current?.scrollToEnd({ animated: false });
    }, 450);
  }, [reducedMotion]);
  const followToEnd = useCallback(() => {
    if (Date.now() < settleUntil.current) listRef.current?.scrollToEnd({ animated: false });
    else if (Date.now() < initialSettleUntil.current) listRef.current?.scrollToEnd({ animated: false });
  }, []);
  const stopFollowing = useCallback(() => {
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = null;
    settleUntil.current = 0;
    initialSettleUntil.current = 0;
  }, []);

  // A queued correction belongs to the current chat, never the next chat or an unmounted list.
  useEffect(() => () => {
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = null;
    settleUntil.current = 0;
  }, [activeThreadId]);

  useEffect(() => {
    const hasTarget = params.notificationRunId || params.notificationMessageId || params.notificationDeckId || params.notificationComputerGoalId;
    if (!activeThreadId || !messageCount || threadLoading || hasTarget || initialScrollThread.current === activeThreadId) return;
    initialScrollThread.current = activeThreadId;
    const timers = [0, 120, 420].map((delay) => setTimeout(() => {
      if (Date.now() < initialSettleUntil.current) listRef.current?.scrollToEnd({ animated: false });
    }, delay));
    return () => timers.forEach(clearTimeout);
  }, [activeThreadId, messageCount, params.notificationComputerGoalId, params.notificationDeckId, params.notificationMessageId, params.notificationRunId, threadLoading]);

  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setKeyboardVisible(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return (
    <Animated.View entering={reducedMotion ? undefined : FadeIn.duration(140)} style={{ flex: 1 }}>
      <KeyboardAvoidingView
        testID="chat-screen"
        onLayout={() => requestAnimationFrame(markChatNavigationLayout)}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, backgroundColor: colors.background }}
      >
      <Stack.Screen options={{ headerShown: false }} />
      <ThreadPrimitive.Root style={{ flex: 1, minHeight: 0 }}>
        {/* Messages run up under the header; the list's top padding follows the header's height. */}
        <View style={{ flex: 1, minHeight: 0 }}>
          <ChatBody keyboardVisible={keyboardVisible} loading={false} topInset={headerHeight} bottomInset={composerHeight} listRef={listRef} onAway={onAway} onContentSizeChange={followToEnd} onScrollBeginDrag={stopFollowing} away={away} />
          <View
            pointerEvents="box-none"
            onLayout={(event) => setHeaderHeight(Math.round(event.nativeEvent.layout.height))}
            style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 2, backgroundColor: colors.background }}
          >
            <TopFade height={headerHeight + 24} solid={headerHeight} />
            <ChatHeader onBackToInbox={onBackToInbox} />
            <GroupMissionBanner />
            <ChatSyncNotice />
          </View>
          {/* The composer floats too: messages pass softly behind it and fade out at the bottom. */}
          <View
            pointerEvents="box-none"
            onLayout={(event) => setComposerHeight(Math.round(event.nativeEvent.layout.height))}
            style={{ position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 2 }}
          >
            <BottomFade />
            <View style={{ paddingHorizontal: 12, paddingTop: 8 }}>
              <UsageLine colors={colors} />
              <ChatComposer />
            </View>
            <View style={{ height: keyboardVisible ? 8 : insets.bottom + 6 }} />
          </View>
          {/* Keep the arrow inside the full chat's bounds: a child drawn above the composer
              can be visible there, but native hit testing won't reach outside its parent. */}
          <ScrollToBottom visible={away} bottom={composerHeight + 12} onPress={scrollToBottom} />
        </View>
      </ThreadPrimitive.Root>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}
