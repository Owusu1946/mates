import { useReplyMate } from "./use-reply-mate";
import { useConnectedMentionApps } from "./use-connected-mention-apps";
import { ChatComposer } from "./chat-composer";
import { useChatColors, type ChatPalette } from "./chat-colors";
import { isUsefulCard } from "./timing-store";
import { SVG } from "@mhaadi/svg/react-native";
import { escapeSvgAttribute } from "@muse-clone/client-core/svg";
import {
  ActionBarPrimitive,
  BranchPickerPrimitive,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiEvent,
  useAuiState,
} from "@assistant-ui/react-native";
import * as Clipboard from "expo-clipboard";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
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
import { isMessageLive, isWaitingPlaceholder, ToolWorkflowCard } from "./workflow-card";
import { PulseDot } from "./pulse-dot";
import { NEEDS_YOU, useComputer } from "../computer/use-computer";
import { AppResponseCard } from "./app-results";
import { RidesCard } from "./rides-card";
import { RideLocationCard } from "./ride-location-card";
import { BrowserCard } from "./browser-card";
import type { WorkflowCard } from "@expojet/api-contract";
import { useAuth } from "@clerk/expo";
import { runRequest } from "./background-chat";
import { FeedbackSheet, type FeedbackReason } from "./feedback-sheet";
import { takeFirstTextLayoutMs, markFirstUsefulLayout, markChatNavigationLayout } from "./chat-timing";
import { ScheduleCard } from "./schedule-card";
import { MemoriesChip, MemoryCard } from "./memory-card";
import { GitHubConnectCard } from "./github-connect-card";
import { ConsultCard } from "./consult-card";
import { ComparisonCard } from "./comparison-card";
import { PlanCard } from "./plan-card";
import { MatesList } from "./drawer-mates-list";
import {
  DEFAULT_GRADIENT,
  useChats,
  useCurrentChat,
  useLeaderName,
  useMateName,
  useThreadTitle,
  type ChatSummary,
} from "../mates/data";
import { shouldShowThreadHydrating } from "./thread-hydrating";
import { Glow } from "../onboarding/glow";
import { GroupAvatar, MateAvatar } from "../mates/mate-avatar";
import { MateCard, MissionBanner, TeamCard } from "../mates/mission";
import { useToast } from "../components/toast";
import { HandoffCard, NoteChip } from "../mates/relay";
import { visibleMentionText } from "./mention-choices";
import { CodeCard } from "./code-card";
import { RunLine } from "./run-line";
import { ComputerCard } from "./computer-card";
import { FriendRequestCard } from "./friend-request-card";
import { PageCard } from "../pages/page-card";
import { AppPageCard } from "../pages/app-page-card";
import { appPageThreadMode } from "./message-tool-siblings";
import {
  createScrollFollowState,
  hasScrollMomentum,
  onScrollSettled,
  onScrollToLatestTap,
  onUserBeginScroll,
  shouldFollowToEnd,
  shouldRecoverPinnedScroll,
  shouldShowScrollToLatest,
  type ScrollFollowState,
} from "./chat-scroll-follow";
import { DeckCard } from "../decks/deck-card";
import { SourcesCard } from "./sources-card";
import { ComposerTextInput } from "./composer-input";
import { ActionApproval } from "./action-approval";
import { AppLogo } from "../connections/app-connection";
import { GlassContainer } from "expo-glass-effect";
import { LiquidGlassButton } from "../components/ui/liquid-glass-button";
import * as Haptics from "expo-haptics";
import { MessageAttachments } from "./attachment-views";
import { LimitReply, limitError, UsageLine } from "../usage/usage-notice";
import { WatchCard } from "./watch-card";
import { MeetingPrepCard } from "./meeting-prep-card";
import { MorningBriefCard, parseMorningBrief } from "./morning-brief-card";
import { ThinkingStatus } from "./thinking-status";
import { delegationMessageIndex, notificationMessageIndex } from "./run-message-target";

type ChatIconName = React.ComponentProps<typeof ChatIcon>["name"];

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
  const running = useAuiState(isMessageLive);
  const parts = useAuiState((state) => state.message.parts);
  const messageId = useAuiState((state) => state.message.id);
  const { mate, mateName } = useReplyMate();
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

function ToolCallPart({ part }: { part: { toolCallId?: string; result?: unknown } }) {
  const cancelled = useAuiState((state) => state.message.status?.type === "incomplete" && state.message.status.reason === "cancelled");
  const messageParts = useAuiState((state) => state.message.content);
  const runId = useAuiState((state) => {
    const custom = state.message.metadata?.custom as { delegationId?: unknown } | undefined;
    return typeof custom?.delegationId === "string" ? custom.delegationId : null;
  });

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
    card.kind === "rides" ? <RidesCard state={card} /> : card.kind === "ride_location" ? <RideLocationCard state={card} /> : card.kind === "approval" ? <ActionApproval state={card} /> : card.kind === "speaker" ? <SpeakerLabel state={card} /> : card.kind === "team" ? <TeamCard state={card} /> : card.kind === "mate" ? <MateCard state={card} /> : card.kind === "handoff" ? <HandoffCard state={card} /> : card.kind === "comparison" ? <ComparisonCard state={card} /> : card.kind === "note" ? <NoteChip state={card} /> : card.kind === "code" ? (card.code?.projectId ? <RunLine state={card} /> : <CodeCard state={card} />) : card.kind === "github" ? <GitHubConnectCard state={card} /> : card.kind === "deck" ? <DeckCard state={card} /> : card.kind === "sources" ? <SourcesCard state={card} /> : card.kind === "memory" ? <MemoryCard state={card} /> : card.kind === "memories" ? <MemoriesChip state={card} /> : card.kind === "consult" ? <ConsultCard state={card} /> : card.kind === "plan" ? <PlanCard state={card} /> : card.kind === "schedule" ? <ScheduleCard state={card} /> : card.kind === "watch" ? <WatchCard state={card} /> : card.kind === "prep" ? <MeetingPrepCard state={card} /> : card.kind === "browser" ? <BrowserCard state={card} /> : card.kind === "computer" ? <ComputerCard state={card} /> : card.kind === "friend_request" ? <FriendRequestCard state={card} /> : card.kind === "page" ? (card.page?.format === "app" ? <AppPageCard state={card} threadMode={appPageThreadMode(messageParts, part.toolCallId, card)} /> : <PageCard state={card} />) : ["choice", "results"].includes(
      card.kind,
    ) ? (
      <AppResponseCard state={card} />
    ) : (
      <ToolWorkflowCard state={card} />
    )
  );
}

function shownCard(card: WorkflowCard | undefined, cancelled: boolean): WorkflowCard | undefined {
  if (!card || !cancelled || card.phase !== "running") return card;
  return { ...card, phase: "error", label: "Stopped", detail: undefined };
}

function ReplyFailed() {
  return <>{useMateName()} couldn’t reply. Please try again.</>;
}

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
  const hasText = useAuiState((state) => state.message.content.some((part) => part.type === "text" && part.text.trim().length > 0));
  const parts = useAuiState((state) => state.message.content);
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
  const assistantOrdered = !user && !editing && hasContent;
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
          {assistantOrdered ? (
            <>
              {parts
                .filter((part): part is Extract<typeof part, { type: "text" }> => part.type === "text")
                .map((part, index) =>
                  morningBrief ? (
                    index === 0 ? <MorningBriefCard key="morning-brief" brief={morningBrief} /> : null
                  ) : part.text.trim() ? (
                    <View key={`text-${index}`} onLayout={onTextLayout}>
                      <RichText colors={richColors}>{part.text}</RichText>
                    </View>
                  ) : null,
                )}
              {parts.map((part, index) =>
                part.type === "tool-call" ? (
                  <ToolCallPart key={part.toolCallId ?? `tool-${index}`} part={part} />
                ) : null,
              )}
            </>
          ) : (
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
          )}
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

function GroupMissionBanner() {
  const chat = useCurrentChat();
  return chat?.kind === "group" ? <MissionBanner chatId={chat.id} /> : null;
}

function SpeakerLabel({ state }: { state: WorkflowCard }) {
  const colors = useChatColors();
  if (!state.speaker) return null;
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

const MESSAGE_GAP = 18;
const KEEP_POSITION = { minIndexForVisible: 0 };
const NO_PAGING = { hasMore: false, loading: false, known: false };
const noSubscribe = () => () => {};

// FlatList initially lays out at the top; wait for a user scroll before paging older messages.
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

function scrollDistance(event: NativeSyntheticEvent<NativeScrollEvent>) {
  const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
  return contentSize.height - (contentOffset.y + layoutMeasurement.height);
}

function ChatBody({
  keyboardVisible,
  loading,
  topInset,
  bottomInset,
  listRef,
  onAway,
  onContentSizeChange,
  onScrollBeginDrag,
  onScrollMetrics,
  onMomentumEnd,
  onDragEnd,
  pinnedToLatest,
}: {
  keyboardVisible: boolean;
  loading: boolean;
  topInset: number;
  bottomInset: number;
  listRef: React.RefObject<FlatList<any> | null>;
  onAway: (away: boolean) => void;
  onContentSizeChange: () => void;
  onScrollBeginDrag: () => void;
  onScrollMetrics: (distanceFromBottom: number) => void;
  onMomentumEnd: (distanceFromBottom: number) => void;
  onDragEnd: (distanceFromBottom: number, hasMomentum: boolean) => void;
  pinnedToLatest: boolean;
}) {
  const isEmpty = useAuiState((state) => state.thread.isEmpty);
  const isLoading = useAuiState((state) => state.thread.isLoading);
  const currentChat = useCurrentChat();
  const hydrating = shouldShowThreadHydrating({
    isEmpty,
    threadLoading: isLoading,
    screenLoading: loading,
    hasInboxPreview: !!currentChat?.preview,
  });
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
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const distance = scrollDistance(event);
      onScrollMetrics(distance);
      onAway(shouldShowScrollToLatest(distance));
    },
    [onAway, onScrollMetrics],
  );
  const onMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => onMomentumEnd(scrollDistance(event)),
    [onMomentumEnd],
  );
  const onScrollEndDrag = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { velocity, targetContentOffset, contentOffset } = event.nativeEvent;
    onDragEnd(scrollDistance(event), hasScrollMomentum(velocity?.y, targetContentOffset ? targetContentOffset.y - contentOffset.y : 0));
  }, [onDragEnd]);
  useEffect(() => {
    if (isEmpty) onAway(false);
  }, [isEmpty, onAway]);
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
      paddingBottom: bottomInset + 16 - MESSAGE_GAP,
    }),
    [topInset, bottomInset],
  );
  return (
    <View style={{ flex: 1, minHeight: 0, paddingTop: isEmpty ? topInset : 0, paddingBottom: isEmpty ? bottomInset : 0 }}>
      {hydrating ? (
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
          onMomentumScrollEnd={onMomentumScrollEnd}
          onScrollEndDrag={onScrollEndDrag}
          history={earlier.history}
          ListHeaderComponent={earlier.loading ? EarlierLoading : undefined}
          scrollEventThrottle={64}
          autoScroll={pinnedToLatest}
          scrollToBottomOnInitialize={pinnedToLatest}
          scrollToBottomOnThreadSwitch={pinnedToLatest}
          scrollToBottomOnRunStart={!targetKey && !switchingChat}
          initialNumToRender={30}
          maxToRenderPerBatch={20}
          windowSize={21}
          maintainVisibleContentPosition={pinnedToLatest ? undefined : KEEP_POSITION}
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
    { label: "Routines", icon: "tasks", href: "/tasks" },
    { label: "Apps", icon: "connections", href: "/connections" },
  ] as const;
  const shortcutItems = [
    { label: "Text your mates", icon: "texting", href: "/texting" },
    { label: "Friends", icon: "friends", href: "/friends" },
    { label: "Morning brief", icon: "morningBrief", href: "/morning-brief" },
  ] as const;

  const close = () => onClose();
  const menuRow = (item: { label: string; icon: ChatIconName; href: string }) => (
    <Pressable
      key={item.label}
      accessibilityRole="button"
      onPress={() => {
        close();
        router.push(item.href as never);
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
      <ChatIcon name={item.icon} color={colors.foreground} size={24} />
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
  );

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
        {menuItems.map((item) => menuRow(item))}
        <Text
          accessibilityRole="header"
          style={{
            marginTop: 18,
            marginBottom: 6,
            paddingHorizontal: 2,
            color: colors.mutedForeground,
            fontFamily: "DMSans_600SemiBold",
            fontSize: 13,
            letterSpacing: 0.2,
          }}
        >
          Shortcuts
        </Text>
        {shortcutItems.map((item) => menuRow(item))}
      </View>

      <View style={{ flex: 1 }} />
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

function ChatTitle({ maxWidth = 230 }: { maxWidth?: number }) {
  const colors = useChatColors();
  const router = useRouter();
  const chat = useCurrentChat();
  const leaderName = useLeaderName();
  const threadTitle = useThreadTitle();
  const name = chat?.kind === "mate" ? chat.mate?.name ?? chat.title : chat?.kind === "group" ? chat.title : !chat && threadTitle ? threadTitle : leaderName;
  const profile =
    chat?.kind === "mate" && chat.mate ? `/mate/${chat.mate.id}` : chat?.kind === "group" ? `/group/${chat.id}` : null;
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

function BottomFade() {
  const colors = useChatColors();
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: -28, bottom: 0 }}>
      <SVG src={`<svg><defs><linearGradient id="chat-bottom-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(0)}"></stop><stop offset="0.35" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(0.72)}"></stop><stop offset="0.7" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(0.9)}"></stop><stop offset="1" stop-color="${escapeSvgAttribute(colors.background)}" stop-opacity="${escapeSvgAttribute(1)}"></stop></linearGradient></defs><rect width="100%" height="100%" fill="url(#chat-bottom-fade)"></rect></svg>`} width="100%" height="100%" accessible={false} />
    </View>
  );
}

function ScrollToBottom({ visible, bottom, onPress }: { visible: boolean; bottom: number; onPress: () => void }) {
  const colors = useChatColors();
  const { isDark } = useTheme();
  const reduced = useReducedMotion();
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = reduced ? (visible ? 1 : 0) : withTiming(visible ? 1 : 0, { duration: visible ? 220 : 160 });
  }, [visible, reduced, shown]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - shown.value) * 10 }, { scale: 0.01 + shown.value * 0.99 }] }));
  return (
    <Animated.View
      pointerEvents={visible ? "box-none" : "none"}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      style={[{ position: "absolute", bottom, left: 0, right: 0, alignItems: "center", zIndex: 3 }, style]}
    >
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
      drawerType="back"
      drawerStyle={{ width: Math.min(width * 0.82, 380), backgroundColor: colors.background }}
      overlayStyle={{ backgroundColor: isDark ? "rgba(0,0,0,0.12)" : "transparent" }}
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
  const params = useLocalSearchParams<{ notificationChatId?: string; notificationRunId?: string; notificationMessageId?: string; notificationDeckId?: string; notificationComputerGoalId?: string }>();
  const hasHistoryTarget = !!(params.notificationChatId || params.notificationRunId || params.notificationMessageId || params.notificationDeckId || params.notificationComputerGoalId);
  const targetPending = useRef(hasHistoryTarget);
  targetPending.current = hasHistoryTarget;
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(insets.top + 64);
  const [composerHeight, setComposerHeight] = useState(insets.bottom + 72);
  const listRef = useRef<FlatList<any>>(null);
  const [away, setAway] = useState(false);
  const [pinnedToLatest, setPinnedToLatest] = useState(!hasHistoryTarget);
  const follow = useRef<ScrollFollowState>(createScrollFollowState(Date.now(), 5000, hasHistoryTarget));
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recoveryFrame = useRef<number | null>(null);
  const userScrolling = useRef(false);
  const initialScrollThread = useRef<string | null>(null);
  const onAway = useCallback((value: boolean) => setAway((current) => (current === value ? current : value)), []);

  const clearSettleTimer = useCallback(() => {
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = null;
    if (recoveryFrame.current !== null) cancelAnimationFrame(recoveryFrame.current);
    recoveryFrame.current = null;
  }, []);

  const scrollToEndIfFollowing = useCallback(() => {
    if (targetPending.current || !shouldFollowToEnd(follow.current, Date.now())) return;
    listRef.current?.scrollToEnd({ animated: false });
  }, []);

  const scrollToBottom = useCallback(() => {
    clearSettleTimer();
    userScrolling.current = false;
    follow.current = onScrollToLatestTap(follow.current, Date.now());
    setPinnedToLatest(true);
    listRef.current?.scrollToEnd({ animated: !reducedMotion });
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      scrollToEndIfFollowing();
    }, 450);
  }, [clearSettleTimer, reducedMotion, scrollToEndIfFollowing]);

  const followToEnd = useCallback(() => {
    scrollToEndIfFollowing();
  }, [scrollToEndIfFollowing]);

  const stopFollowing = useCallback(() => {
    clearSettleTimer();
    follow.current = onUserBeginScroll(follow.current);
    setPinnedToLatest(false);
  }, [clearSettleTimer]);

  const onScrollMetrics = useCallback(
    (distanceFromBottom: number) => {
      if (!targetPending.current && recoveryFrame.current === null && shouldRecoverPinnedScroll(follow.current.pinLatest, distanceFromBottom)) {
        recoveryFrame.current = requestAnimationFrame(() => {
          recoveryFrame.current = null;
          scrollToEndIfFollowing();
        });
      }
    },
    [scrollToEndIfFollowing],
  );

  const beginUserScroll = useCallback(() => {
    userScrolling.current = true;
    stopFollowing();
  }, [stopFollowing]);

  const onMomentumEnd = useCallback((distanceFromBottom: number) => {
    // Programmatic notification scrolls must not re-pin, even near the bottom.
    if (!userScrolling.current || targetPending.current) return;
    userScrolling.current = false;
    const next = onScrollSettled(distanceFromBottom, follow.current);
    follow.current = next;
    setPinnedToLatest(next.pinLatest);
  }, []);

  const onDragEnd = useCallback((distanceFromBottom: number, hasMomentum: boolean) => {
    if (!hasMomentum) onMomentumEnd(distanceFromBottom);
  }, [onMomentumEnd]);

  useAuiEvent("thread.runStart", () => {
    if (!targetPending.current) scrollToBottom();
  });

  useEffect(() => clearSettleTimer, [clearSettleTimer]);

  useEffect(() => {
    clearSettleTimer();
    userScrolling.current = false;
    follow.current = createScrollFollowState(Date.now(), 5000, targetPending.current);
    setPinnedToLatest(follow.current.pinLatest);
    setAway(false);
    initialScrollThread.current = null;
  }, [activeThreadId, clearSettleTimer]);

  useEffect(() => {
    if (hasHistoryTarget) {
      userScrolling.current = false;
      stopFollowing();
    }
    // Clearing route params after navigation does not resume following.
  }, [hasHistoryTarget, stopFollowing]);

  useEffect(() => {
    const hasTarget = params.notificationRunId || params.notificationMessageId || params.notificationDeckId || params.notificationComputerGoalId;
    if (!activeThreadId || !messageCount || threadLoading || hasTarget || initialScrollThread.current === activeThreadId) return;
    initialScrollThread.current = activeThreadId;
    const timers = [0, 120, 420].map((delay) => setTimeout(scrollToEndIfFollowing, delay));
    return () => timers.forEach(clearTimeout);
  }, [activeThreadId, messageCount, params.notificationComputerGoalId, params.notificationDeckId, params.notificationMessageId, params.notificationRunId, scrollToEndIfFollowing, threadLoading]);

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
        <View style={{ flex: 1, minHeight: 0 }}>
          <ChatBody
            keyboardVisible={keyboardVisible}
            loading={false}
            topInset={headerHeight}
            bottomInset={composerHeight}
            listRef={listRef}
            onAway={onAway}
            onContentSizeChange={followToEnd}
            onScrollBeginDrag={beginUserScroll}
            onScrollMetrics={onScrollMetrics}
            onMomentumEnd={onMomentumEnd}
            onDragEnd={onDragEnd}
            pinnedToLatest={pinnedToLatest && !hasHistoryTarget}
          />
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
          <ScrollToBottom visible={away} bottom={composerHeight + 12} onPress={scrollToBottom} />
        </View>
      </ThreadPrimitive.Root>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}
