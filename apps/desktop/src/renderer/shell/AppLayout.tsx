import type { ComposerEditorHandle } from "../chat/ComposerEditor.tsx";
import type { NotificationTarget } from "@muse-clone/client-core";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ChatActivityMode } from "../chat/activityModes.ts";
import type { ChatAction } from "../chat/chatFlow.logic.ts";
import { ChatView } from "../chat/ChatView.tsx";
import { jumpToMessage } from "../chat/MessageRow.tsx";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";
import { MateAvatar } from "../chat/MateAvatar.tsx";
import { OpenRunContext } from "../chat/openRun.ts";
import { OpenPageContext } from "../chat/openPage.ts";
import { OpenComputerContext } from "../chat/openComputer.ts";
import { OpenChatContext } from "../chat/openChat.ts";
import { AppPreviewPanel } from "../chat/AppPreviewPanel.tsx";
import { PagePanel } from "../chat/PagePanel.tsx";
import { OpenAppContext } from "../chat/appPages.ts";
import { AppFrame } from "../chat/cards/AppFrame.tsx";
import { formatCallTime } from "../call/call.logic.ts";
import { CallPanel } from "../call/CallPanel.tsx";
import { useCall } from "../call/useCall.ts";
import type { SidePanel } from "../chat/ChatHeader.tsx";
import { useChatFlowFrom } from "../chat/useChatFlow.ts";
import { initialFlow } from "../chat/chatFlow.logic.ts";
import { isBusy, needsYou } from "../computer/computer.logic.ts";
import { ComputerPanel } from "../computer/ComputerPanel.tsx";
import { useComputer } from "../remote/computer.ts";
import { usePcLink } from "../remote/pc.ts";
import { useMateMoods } from "../chat/useMateMoods.ts";
import type { Reply } from "../chat/chatFlow.logic.ts";
import { useLiveChats } from "../remote/liveRuns.ts";
import { RepoPage } from "../code/RepoPage.tsx";
import { RunStatusDot } from "../code/RunStatusDot.tsx";
import { RunView, type CodePanels } from "../code/RunView.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { MOD } from "../components/ui/Kbd.tsx";
import type { Chat, Mate } from "../data/sampleCrew.ts";
import type { ApiChat, ApiMatesBody, Crew, CrewChat } from "../data/toDesktop.logic.ts";
import { matesKey, useCrewActions } from "../remote/crew.ts";
import { useActivity } from "../remote/activity.ts";
import { mateForChat } from "../remote/activity.logic.ts";
import { useFriendsBadge } from "../remote/friends.ts";
import type { PermissionMode } from "../code/contextStrip.logic.ts";
import { useCodeList, useStartRun } from "../remote/code.ts";
import { ContextPage } from "../personal/ContextPage.tsx";
import { HandlingPage } from "../personal/HandlingPage.tsx";
import { MateDirectory } from "../personal/MateDirectory.tsx";
import { RecallDialog } from "../personal/RecallDialog.tsx";
import type { Moment } from "../personal/data.ts";
import { FriendsPage } from "../places/FriendsPage.tsx";
import { NewGroupDialog, type NewGroup } from "../places/NewGroupDialog.tsx";
import { NewMateDialog, type NewMate } from "../places/NewMateDialog.tsx";
import { SettingsDialog } from "../places/SettingsDialog.tsx";
import { Sidebar } from "../sidebar/Sidebar.tsx";
import { jumpTargets, type Selection } from "../sidebar/Sidebar.logic.ts";
import { PinGlyph } from "../sidebar/PinMenu.tsx";
import { togglePinned, usePins } from "../sidebar/pins.ts";
import { useStableCallback } from "../hooks/useStableCallback.ts";
import { showsCoding } from "../settings/coding.logic.ts";
import { markCodingEngaged, useCoding } from "../settings/coding.ts";
import { THEMES } from "../theme/appearance.logic.ts";
import { setAppearance } from "../theme/appearance.ts";
import { CommandPalette, type PaletteItem } from "./CommandPalette.tsx";
import { FOCUS_ORDER, nextFocusArea, type FocusArea } from "./focusAreas.logic.ts";
import { TitleBar } from "./TitleBar.tsx";
import { useGlobalShortcuts } from "./useGlobalShortcuts.ts";
import { platform } from "../platform.ts";
import { useCompactLayout } from "../hooks/useCompactLayout.ts";
import { browserSelection, navigateBrowser } from "./browserNavigation.ts";

function focusArea(area: FocusArea) {
  const element = document.querySelector<HTMLElement>(`[data-focus-area="${area}"]`);
  const target = area === "sidebar" ? (element?.querySelector<HTMLElement>('[aria-current="page"]') ?? element?.querySelector<HTMLElement>("button")) : element;
  target?.focus();
}

type AppLayoutProps = {
  you: string;
  email: string | undefined;
  crew: Crew;
  unread: Record<string, boolean>;
  onSeen: (chatId: string) => void;
  hasProjects?: boolean;
  onSignOut: () => void;
};

/** The crew window: title bar, sidebar and whatever's selected (T3 Code's AppSidebarLayout). */
export function AppLayout({ you, email, crew, unread, onSeen, hasProjects, onSignOut }: AppLayoutProps) {
  const compact = useCompactLayout();
  const [flow, dispatch] = useChatFlowFrom(() => initialFlow({}, {}));
  const leadChatId = crew.chats.find((candidate) => candidate.kind === "mate" && candidate.leadId === crew.leadId)?.id ?? crew.chats[0]?.id ?? "";
  const [selection, setSelection] = useState<Selection>({ kind: "chat", id: leadChatId });
  const actions = useCrewActions();
  const [recalledChats, setRecalledChats] = useState<CrewChat[]>([]);
  const [recallOpen, setRecallOpen] = useState(false);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [creating, setCreating] = useState<"mate" | "group" | null>(null);
  const [call, callDispatch] = useCall();
  const computer = useComputer();
  usePcLink();
  const queryClient = useQueryClient();
  const [side, setSide] = useState<SidePanel>(null);
  const [sideMaximized, setSideMaximized] = useState(false);
  // A project's app running on this computer, shown in the side panel (main/code/AppPreview.ts).
  const [preview, setPreview] = useState<AppPreviewOpen | null>(null);
  const computerGoal = computer.view?.state === "on" && (computer.view.goal?.status === "running" || computer.view.goal?.status === "waiting") ? computer.view.goal : null;
  const [sidebarOpen, setSidebarOpen] = useState(() => !compact);
  useEffect(() => setSidebarOpen(!compact), [compact]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState("activity");
  const openSettings = (section = "account") => {
    if (compact) setSidebarOpen(false);
    setPaletteOpen(false);
    setSettingsSection(section);
    setSettingsOpen(true);
  };
  const [activityMode, setActivityMode] = useState<ChatActivityMode>(() => {
    try {
      return localStorage.getItem("mates.chat-activity") === "detailed" ? "detailed" : "quiet";
    } catch {
      return "quiet";
    }
  });
  const changeActivityMode = (next: ChatActivityMode) => {
    setActivityMode(next);
    try {
      localStorage.setItem("mates.chat-activity", next);
    } catch {
    }
  };
  const composerRef = useRef<ComposerEditorHandle>(null);
  const [codeDrafts, setCodeDrafts] = useState<Record<string, string>>({});
  const [panels, setPanels] = useState<CodePanels>({ diff: false, tab: "diff", terminal: false, diffStyle: "unified", wrap: false, focusPath: null });
  const changePanels = (change: Partial<CodePanels>) => setPanels({ ...panels, ...change });

  const [editing, setEditing] = useState<string | null>(null);
  const allMates = crew.mates;
  const chats: CrewChat[] = [...crew.chats, ...crew.earlier, ...recalledChats.filter((held) => ![...crew.chats, ...crew.earlier].some((chat) => chat.id === held.id))];
  const live = useLiveChats();
  const leadOf = (chatId: string) => chats.find((candidate) => candidate.id === chatId)?.leadId;
  const mateOf = (chatId: string | null) => mateForChat(chatId, chats, crew.leadId);
  const activity = useActivity(mateOf);
  const friendsBadge = useFriendsBadge();

  const needsYouCount = activity.items.filter((item) => item.status === "needsYou").length;
  useEffect(() => platform.notifications.setBadge(needsYouCount), [needsYouCount]);

  useEffect(() => platform.notifications.onNotice(() => void queryClient.invalidateQueries({ queryKey: ["findings"] })), [queryClient]);
  const replies: Record<string, Reply> = Object.fromEntries(
    Object.entries(live).flatMap(([chatId, state]) => {
      const mateId = leadOf(chatId);
      return mateId && state.phase !== "waiting" ? [[chatId, { chatId, mateId, phase: state.phase === "thinking" ? "thinking" : "streaming", full: "", shown: 0 } satisfies Reply]] : [];
    }),
  );
  const steps = Object.fromEntries(Object.entries(live).flatMap(([chatId, state]) => (leadOf(chatId) ? [[leadOf(chatId)!, state]] : [])));
  const moods = useMateMoods(replies);
  const liveMates: Record<string, Mate> = Object.fromEntries(
    allMates.map((mate) => {
      const status = moods.moodOf(mate.id);
      const now = steps[mate.id];
      if (now?.phase === "waiting") return [mate.id, { ...mate, status: "waiting", step: now.step ?? "Waiting on you" }];
      if (status) return [mate.id, { ...mate, status, ...(now?.step ? { step: now.step } : {}) }];
      if (computerGoal?.mateId === mate.id) {
        return [mate.id, { ...mate, status: needsYou(computerGoal) ? "waiting" : "working", step: computerGoal.step ?? "Using your computer" }];
      }
      return [mate.id, mate];
    }),
  );
  const crewMates: Record<string, Mate> = Object.fromEntries(allMates.map((mate) => [mate.id, mate]));
  const { pins } = usePins();
  const targets = jumpTargets(
    chats.filter((chat) => chat.kind === "mate").map((chat) => chat.id),
    chats.filter((chat) => chat.kind === "group").map((chat) => chat.id),
    pins.filter((id) => chats.some((chat) => chat.id === id)),
  );
  const chatDispatch = (action: ChatAction) => {
    if (action.type === "draft") moods.noteTyping(action.text.trim() ? (chats.find((candidate) => candidate.id === action.chatId)?.leadId ?? null) : null);
    if (action.type === "send") moods.noteTyping(null);
    dispatch(action);
  };
  const chat = selection.kind === "chat" ? chats.find((candidate) => candidate.id === selection.id) : undefined;

  useEffect(() => {
    platform.notifications.setCurrentChat(chat?.id ?? null);
    return () => platform.notifications.setCurrentChat(null);
  }, [chat?.id]);


  const seeOpenChat = useStableCallback(() => {
    if (chat && document.hasFocus()) onSeen(chat.id);
  });
  useEffect(() => {
    seeOpenChat();
    window.addEventListener("focus", seeOpenChat);
    return () => window.removeEventListener("focus", seeOpenChat);
  }, [chat?.id, chat?.at, seeOpenChat]);
  const coder = (crew.leadId && crewMates[crew.leadId]) || allMates[0]!;
  const coding = useCoding();
  const codingOn = showsCoding(coding.preference, { engaged: coding.engaged, hasProjects: hasProjects !== false });
  // Your projects and runs, live (remote/code.ts).
  const code = useCodeList(codingOn);
  const startRunIn = useStartRun();
  const runId = selection.kind === "run" ? selection.id : null;
  const runRow = runId ? code.runs.find((candidate) => candidate.id === runId) : undefined;
  const placeOf = (placeId: string | undefined) => code.places.find((candidate) => candidate.id === placeId);

  const select = (next: Selection, recordHistory = true) => {
    setSelection(next);
    if (compact) setSidebarOpen(false);
    if (!platform.isDesktop && recordHistory) navigateBrowser(next);
    if (next.kind === "chat") {
      dispatch({ type: "open", chatId: next.id });
      onSeen(next.id);
    }
  };

  const followHistory = useStableCallback(() => {
    const next = browserSelection();
    if (next && (next.kind === "repo" || next.kind === "run") && codingOn && code.loading) return;
    const valid = next && (next.kind === "chat" ? chats.some((chat) => chat.id === next.id)
      : next.kind === "place" ? ["handling", "context", "activity", "routines", "friends", "computer"].includes(next.id)
      : next.kind === "repo" ? codingOn && code.places.some((place) => place.id === next.id)
      : codingOn && code.runs.some((run) => run.id === next.id));
    const target = valid ? next : { kind: "chat" as const, id: leadChatId };
    select(target, false);
    if (!valid) navigateBrowser(target, true);
  });
  useEffect(() => {
    if (platform.isDesktop) return;
    if (window.location.hash) followHistory();
    else navigateBrowser({ kind: "chat", id: leadChatId }, true);
    window.addEventListener("hashchange", followHistory);
    return () => window.removeEventListener("hashchange", followHistory);
  }, [followHistory, leadChatId, code.loading]);

  useEffect(() => {
    if (!compact || !sidebarOpen) return;
    const sidebar = document.querySelector<HTMLElement>(".workspace-sidebar");
    const previous = document.activeElement;
    sidebar?.querySelector<HTMLElement>('[aria-current="page"], button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setSidebarOpen(false);
      if (event.key !== "Tab") return;
      const controls = [...(sidebar?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, [tabindex="0"]') ?? [])].filter((element) => element.getClientRects().length > 0 && !element.closest("[inert]") && getComputedStyle(element).visibility !== "hidden");
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (previous instanceof HTMLElement && sidebar?.contains(document.activeElement)) previous.focus();
    };
  }, [compact, sidebarOpen]);

  // Seeing a mate's code work counts as starting to code: in Automatic, Projects appears from here.
  const openRun = (runId: string) => {
    markCodingEngaged();
    select({ kind: "run", id: runId });
  };

  const askToBuild = () => {
    select({ kind: "chat", id: leadChatId });
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  /** Starts work in a project and opens the run. */
  const startRun = async (projectId: string, task: string, mode: PermissionMode) => {
    const created = await startRunIn(projectId, task, mode);
    markCodingEngaged();
    select({ kind: "run", id: created });
  };

  const inCall = call !== null && call.phase !== "ended";
  const openSide = (next: SidePanel, from: Chat) => {
    if (next === "call" && !inCall) callDispatch({ type: "start", chatId: from.id, memberIds: from.mateIds, at: Date.now() });
    if (side === "page" && next !== "page") closePage();
    if (next !== side) setSideMaximized(false);
    setSide(next);
  };
  const [page, setPage] = useState<string | null>(null);
  const openPage = (url: string) => {
    setPage(url);
    setSide("page");
    platform.pages.open(url);
  };
  const closePage = () => {
    platform.pages.close();
    setPage(null);
  };
  const [appPage, setAppPage] = useState<{ pageId: string; title: string } | null>(null);
  const openApp = (next: { pageId: string; title: string }) => {
    if (side === "page") closePage();
    setAppPage(next);
    setSide("app");
  };
  const endCall = () => {
    if (!call || call.phase === "ended") return;
    const at = Date.now();
    const lead = call.memberIds[0]!;
    const duration = call.phase === "live" ? formatCallTime(at - call.startedAt) : "0:00";
    callDispatch({ type: "end", at });
    dispatch({ type: "append", chatId: call.chatId, messages: [{ id: `call-${at}`, author: lead, text: `Call · ${duration}. I'll take care of what we talked about and keep you posted here.` }] });
  };
  const closeSide = () => {
    if (call?.phase === "ended") callDispatch({ type: "close" });
    if (side === "page") closePage();
    setSide(null);
    setSideMaximized(false);
  };
  // The computer started an app: it opens beside the chat, or floats when no chat is on screen.
  const chatShown = useRef(false);
  chatShown.current = chat !== undefined;
  useEffect(() => {
    if (!platform.isDesktop) return;
    const stopOpen = window.mates.appPreview.onOpen((next) => {
      setPreview(next);
      if (!chatShown.current) return window.mates.appPreview.float(next.projectId);
      window.mates.pages.close();
      setPage(null);
      setSide("preview");
    });
    const stopClosed = window.mates.appPreview.onClosed((projectId) => {
      setPreview((current) => (current?.projectId === projectId ? null : current));
      setSide((current) => (current === "preview" ? null : current));
      setSideMaximized(false);
    });
    return () => {
      stopOpen();
      stopClosed();
    };
  }, []);

  const openChat = (chatId: string) => {
    select({ kind: "chat", id: chatId });
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  const createMate = async (input: NewMate) => {
    const result = await actions.createMate(input);
    if (result.error !== null) return result.error;
    setCreating(null);
    openChat(result.value);
    return null;
  };

  const createGroup = async ({ title, mateIds }: NewGroup) => {
    const result = await actions.createGroup({ title, mateIds });
    if (result.error !== null) return result.error;
    setCreating(null);
    openChat(result.value);
    return null;
  };




  const { getToken, userId } = useAuth();

  const jumpWhenShown = (messageId: string) => {
    let tries = 0;
    const look = () => {
      if (document.getElementById(`message-${messageId}`)) return jumpToMessage(messageId);
      if (++tries < 20) setTimeout(look, 250);
    };
    setTimeout(look, 100);
  };

  const openTarget = (target: NotificationTarget) => {

    const showChat = (chatId: string | undefined, messageId?: string) => {
      const found = chatId ? chats.find((candidate) => candidate.id === chatId) : undefined;
      const shown = found ?? chats.find((candidate) => candidate.id === leadChatId);
      if (!shown) return undefined;
      select({ kind: "chat", id: shown.id });
      if (found && messageId) jumpWhenShown(messageId);
      return shown;
    };
    switch (target.kind) {
      case "morningBrief":
        void apiFetch(() => getToken(), `/v1/morning-brief/${encodeURIComponent(target.id)}/view`, { method: "POST" }).catch(() => undefined);
        showChat(target.chatId);
        return;
      case "reminder":
        if (target.chatId) showChat(target.chatId);
        return;
      case "codeRun":
        if (target.chatId) showChat(target.chatId, target.messageId);
        return;
      case "chat": {
        const shown = showChat(target.chatId, target.messageId);

        if (shown && target.computerGoalId) openSide("computer", shown);
        return;
      }
      case "returnTrips":
      case "feed":
        select({ kind: "place", id: "activity" });
        return;
      case "appPath": {
        if (target.path === "/friends") return select({ kind: "place", id: "friends" });
        if (target.path === "/routines") return select({ kind: "place", id: "routines" });
        if (target.path === "/feed" || target.path === "/return-trips") return select({ kind: "place", id: "activity" });
        if (target.path === "/computer") {
          const shown = showChat(undefined);
          if (shown) openSide("computer", shown);
          return;
        }

        const pageId = target.path.startsWith("/page/") ? target.path.slice("/page/".length) : null;
        if (pageId && showChat(chat?.id ?? undefined)) openApp({ pageId, title: "Page" });
        return;
      }
      default:
        return;
    }
  };

  const receiveHandoff = useStableCallback((handoff: { mateId: string | null; target?: NotificationTarget }) => {
    if (handoff.target) {
      void queryClient.invalidateQueries({ queryKey: ["thread"] });
      void queryClient.invalidateQueries({ queryKey: ["chats"] });
      return openTarget(handoff.target);
    }
    const target = handoff.mateId && crew.chats.find((candidate) => candidate.kind === "mate" && candidate.leadId === handoff.mateId);
    if (!target) return;
    void queryClient.invalidateQueries({ queryKey: ["thread"] });
    void queryClient.invalidateQueries({ queryKey: ["chats"] });
    select({ kind: "chat", id: target.id });
  });
  useEffect(() => {
    const take = () => void platform.takeHandoff().then((handoff) => handoff && receiveHandoff(handoff));
    // One may be waiting from before this window opened, and more can arrive while it's open.
    take();
    return platform.onHandoff(take);
  }, [receiveHandoff]);

  const paletteItems: PaletteItem[] = [
    ...chats.map((candidate): PaletteItem => {
      const lead = liveMates[candidate.leadId]!;
      return {
        id: `chat:${candidate.id}`,
        group: "Go to",
        label: candidate.title,
        hint: candidate.kind === "group" ? "Group" : candidate.kind === "thread" ? lead.name : lead.role,
        keywords: [lead.role, ...candidate.mateIds.map((id) => crewMates[id]!.name)],
        leading: candidate.kind === "group" ? <Icon name="hash" /> : <MateAvatar mate={lead} size={18} />,
        run: () => select({ kind: "chat", id: candidate.id }),
      };
    }),
    ...(codingOn ? code.places : []).map((repoItem): PaletteItem => ({ id: `repo:${repoItem.id}`, group: "Go to", label: repoItem.name, hint: repoItem.where, keywords: ["code", "repo", "project"], leading: <Icon name={repoItem.kind === "repo" ? "branch" : "folder"} />, run: () => select({ kind: "repo", id: repoItem.id }) })),
    { id: "place:handling", group: "Go to", label: "Handling", keywords: ["work", "reminders", "watches", "activity", "results"], leading: <Icon name="activity" />, run: () => select({ kind: "place", id: "handling" }) },
    { id: "place:routines", group: "Go to", label: "Routines", keywords: ["schedule", "every", "daily", "brief"], leading: <Icon name="clock" />, run: () => select({ kind: "place", id: "routines" }) },
    { id: "place:friends", group: "Go to", label: "Friends", keywords: ["people", "invite", "share"], leading: <Icon name="users" />, run: () => select({ kind: "place", id: "friends" }) },
    { id: "settings", group: "Go to", label: "Settings", hint: `${MOD} ,`, keywords: ["preferences", "appearance", "chat activity"], leading: <Icon name="settings" />, run: () => openSettings() },
    { id: "usage", group: "Go to", label: "Usage", keywords: ["plan", "limit", "billing", "subscription"], leading: <Icon name="clock" />, run: () => openSettings("usage") },
    { id: "context", group: "Go to", label: "Context", keywords: ["remember", "forget", "memories", "current"], leading: <Icon name="brain" />, run: () => select({ kind: "place", id: "context" }) },
    { id: "recall", group: "Go to", label: "Recall", keywords: ["history", "search", "earlier"], leading: <Icon name="search" />, run: () => setRecallOpen(true) },
    ...(codingOn ? code.runs : []).map((runItem): PaletteItem => ({
      id: `run:${runItem.id}`,
      group: "Runs",
      label: runItem.title,
      hint: placeOf(runItem.placeId)?.name,
      keywords: [runItem.branch, runItem.status === "waiting" ? "needs you" : runItem.status],
      leading: <RunStatusDot status={runItem.status} />,
      run: () => select({ kind: "run", id: runItem.id }),
    })),
    { id: "new-mate", group: "Actions", label: "New mate", keywords: ["create", "add", "assistant"], leading: <Icon name="plus" />, run: () => setCreating("mate") },
    { id: "new-group", group: "Actions", label: "New group", keywords: ["create", "team", "together"], leading: <Icon name="users" />, run: () => setCreating("group") },
    ...(chat && chat.id !== leadChatId
      ? [{ id: "pin-chat", group: "Actions", label: pins.includes(chat.id) ? `Unpin ${chat.title}` : `Pin ${chat.title}`, keywords: ["pin", "favourite", "shelf"], leading: <PinGlyph />, run: () => togglePinned(chat.id) } satisfies PaletteItem]
      : []),
    { id: "ask-to-build", group: "Actions", label: `Ask ${coder.name} to build something`, keywords: ["code", "website", "app", "fix", "build"], leading: <MateAvatar mate={coder} size={18} />, run: askToBuild },
    ...(runId && codingOn
      ? [
          { id: "toggle-diff", group: "Actions", label: panels.diff ? "Hide the Diff panel" : "Show the Diff panel", hint: platform.isDesktop ? `${MOD} D` : undefined, keywords: ["changes"], leading: <Icon name="columns" />, run: () => changePanels({ diff: !panels.diff }) } satisfies PaletteItem,
          { id: "toggle-terminal", group: "Actions", label: panels.terminal ? "Hide the commands" : "Show the commands", hint: platform.isDesktop ? `${MOD} J` : undefined, keywords: ["shell", "output", "terminal"], leading: <Icon name="terminal" />, run: () => changePanels({ terminal: !panels.terminal }) } satisfies PaletteItem,
        ]
      : []),
    { id: "scheme:system", group: "Actions", label: "Match the system", keywords: ["appearance", "theme", "auto"], leading: <Icon name="monitor" />, run: () => setAppearance({ scheme: "system" }) },
    { id: "scheme:light", group: "Actions", label: "Light mode", keywords: ["appearance", "theme"], leading: <Icon name="sun" />, run: () => setAppearance({ scheme: "light" }) },
    { id: "scheme:dark", group: "Actions", label: "Dark mode", keywords: ["appearance", "theme", "night"], leading: <Icon name="moon" />, run: () => setAppearance({ scheme: "dark" }) },
    ...THEMES.map((theme): PaletteItem => ({ id: `theme:${theme.name}`, group: "Actions", label: `${theme.label} theme`, keywords: ["appearance", "colours", "colors", theme.blurb], leading: <span className="size-3.5 shrink-0 rounded-full ring-1 ring-line" style={{ background: theme.swatch.brand }} />, run: () => setAppearance({ theme: theme.name }) })),
    { id: "sign-out", group: "Actions", label: "Sign out", keywords: ["log out"], leading: <Icon name="logout" />, run: onSignOut },
  ];

  const { showJumpHints } = useGlobalShortcuts({
    onToggleSidebar: () => setSidebarOpen((open) => !open),
    settingsOpen,
    onJump: (index) => {
      const target = targets[index];
      if (target) select(target);
    },
    onSearch: () => { setPaletteOpen(false); setRecallOpen(!recallOpen); },
    onNewChat: () => { setSidebarOpen(true); setDirectoryOpen(!directoryOpen); },
    onSettings: () => settingsOpen ? setSettingsOpen(false) : openSettings(),
    onCycleFocus: (backwards) => {
      const current = document.activeElement?.closest<HTMLElement>("[data-focus-area]")?.dataset.focusArea as FocusArea | undefined;
      const shown = FOCUS_ORDER.filter((area) => {
        const element = document.querySelector(`[data-focus-area="${area}"]`);
        return element && !element.closest("[inert]");
      });
      const next = nextFocusArea(current ?? null, shown, backwards);
      if (next) focusArea(next);
    },
    onToggleDiff: () => {
      if (runId && codingOn) changePanels({ diff: !panels.diff });
    },
    onToggleTerminal: () => {
      if (runId && codingOn) changePanels({ terminal: !panels.terminal });
    },
  });

  const continueWith = (text: string) => {
    setSide(null);
    setSideMaximized(false);
    const draft = flow.drafts[leadChatId] ?? "";
    chatDispatch({ type: "draft", chatId: leadChatId, text: draft ? `${draft}\n\n${text}` : text });
    openChat(leadChatId);
    requestAnimationFrame(() => composerRef.current?.focus());
  };
  const openRecalledSource = async (id: string) => {
    if (!chats.some((chat) => chat.id === id)) {
      const { chat: source } = await read<{ chat: ApiChat }>(await apiFetch(() => getToken(), `/v1/chats/${encodeURIComponent(id)}`), "This conversation is no longer available.");
      const group = queryClient.getQueryData<ApiMatesBody>(matesKey(userId))?.groups.find((candidate) => candidate.chatId === id);
      const leadId = source.mateId ?? source.leaderMateId ?? crew.leadId;
      if (!leadId || !crew.mates.some((mate) => mate.id === leadId) || (source.kind === "group" && !group)) throw new Error("This conversation’s mate is no longer available.");
      const mateIds = group ? group.mateIds.filter((id) => crew.mates.some((mate) => mate.id === id)) : [leadId];
      setRecalledChats((held) => [...held.filter((chat) => chat.id !== id), {
        id, title: source.title, kind: group ? "group" : source.kind === "mate" ? "mate" : "thread",
        leadId, mateIds, preview: "", time: "", at: source.updatedAt, lastFrom: null,
      }]);
    }
    setSide(null);
    setSideMaximized(false);
    openChat(id);
  };
  const recall = (moment: Moment) => continueWith(`Let’s pick this up from ${new Date(moment.createdAt).toLocaleDateString()}:\n\n“${moment.text}”\n\n`);
  const changeSubject = () => continueWith("Let’s leave that aside for now.\n\n");

  const repo = codingOn && selection.kind === "repo" ? placeOf(selection.id) : undefined;

  return (
    <>
      <RecallDialog open={recallOpen} onOpenChange={setRecallOpen} onRecall={recall} onSource={openRecalledSource} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={paletteItems} />
      <div className="workspace-shell relative flex min-h-0 flex-1" data-sidebar-open={sidebarOpen} data-side-panel-open={Boolean(chat && side)} data-platform={platform.os}>
        {sidebarOpen && <button className="workspace-sidebar-backdrop" aria-label="Close sidebar" onClick={() => setSidebarOpen(false)} />}
        <div className="workspace-sidebar-slot relative shrink-0">
          <div className="workspace-sidebar absolute inset-y-0 left-0 flex w-(--sidebar-width)" inert={!sidebarOpen} role={compact && sidebarOpen ? "dialog" : undefined} aria-modal={compact && sidebarOpen ? true : undefined} aria-label={compact ? "Main navigation" : undefined}>
            <div className="relative h-full w-full">
              <div inert={directoryOpen} aria-hidden={directoryOpen} className="main-sidebar-layer h-full" data-covered={directoryOpen}>
                <Sidebar
                  you={you}
                  chats={chats}
                  leadChatId={leadChatId}
                  onRecall={() => setRecallOpen(true)}
                  onMates={() => { setSidebarOpen(true); setDirectoryOpen(true); }}
                  onCommands={() => setPaletteOpen(true)}
                  mates={liveMates}
                  unread={unread}
                  places={code.places}
                  runs={code.runs}
                  showProjects={codingOn}
                  selection={selection}
                  jumpTargets={targets}
                  showJumpHints={showJumpHints}
                  onSelect={select}
                  placeBadges={{
                    activity: needsYouCount,
                    friends: friendsBadge,
                  }}
                  onOpenSettings={() => openSettings()}
                  onOpenUsage={() => openSettings("usage")}
                  onSignOut={onSignOut}
                />
              </div>
              <MateDirectory
                  open={directoryOpen}
                  chats={chats}
                  mates={liveMates}
                  leadChatId={leadChatId}
                  unread={unread}
                  selectedId={chat?.id}
                  onBack={() => {
                    setDirectoryOpen(false);
                    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('[data-mate-directory-trigger]')?.focus());
                  }}
                  onSelect={(id) => { setDirectoryOpen(false); openChat(id); }}
                  onCreate={(kind) => { setDirectoryOpen(false); if (compact) setSidebarOpen(false); setCreating(kind); }}
                />
            </div>
          </div>
        </div>
        <main className="workspace-main min-w-0 flex-1" inert={compact && sidebarOpen}>
          {chat && (
            <OpenRunContext value={openRun}>
            <OpenPageContext value={openPage}>
            <OpenComputerContext value={chat ? () => openSide("computer", chat) : null}>
            <OpenAppContext value={openApp}>
            <OpenChatContext value={openChat}>
              <ChatView
                key={chat.id}
                chat={chat}
                personal={chat.id === leadChatId}
                onRecall={() => setRecallOpen(true)}
                onChangeSubject={changeSubject}
                mates={liveMates}
                timelineMates={crewMates}
                flow={flow}
                dispatch={chatDispatch}
                composerRef={composerRef}
                quiet={activityMode === "quiet"}
                side={side}
                inCall={inCall}
                computerBusy={isBusy(computer.view)}
                onSide={(next) => (next ? openSide(next, chat) : closeSide())}
                sideMaximized={sideMaximized}
                onSideMaximize={side === "preview" || side === "page" || side === "app" ? () => setSideMaximized(!sideMaximized) : undefined}
                onEdit={() => setEditing(chat.id)}
                sidePanel={
                  side === "call" && call ? (
                    <CallPanel call={call} mates={liveMates} you={you} dispatch={callDispatch} onEnd={endCall} onClose={closeSide} />
                  ) : side === "computer" ? (
                    <ComputerPanel computer={computer} mates={liveMates} />
                  ) : side === "page" && page ? (
                    <PagePanel url={page} />
                  ) : side === "app" && appPage ? (
                    <AppFrame key={appPage.pageId} pageId={appPage.pageId} title={appPage.title} fill />
                  ) : side === "preview" && preview ? (
                    <AppPreviewPanel key={preview.projectId} projectId={preview.projectId} name={preview.name} url={preview.url} />
                  ) : null
                }
              />
            </OpenChatContext>
            </OpenAppContext>
            </OpenComputerContext>
            </OpenPageContext>
            </OpenRunContext>
          )}
          {selection.kind === "place" && ["handling", "activity", "routines"].includes(selection.id) && <HandlingPage key={selection.id} mates={liveMates} leadId={crew.leadId} mateOf={mateOf} initialTab={selection.id === "activity" ? "updates" : selection.id === "routines" ? "routines" : "open"} onAsk={() => openChat(leadChatId)} onOpenChat={(id) => openChat(chats.some((candidate) => candidate.id === id) ? id : leadChatId)} />}
          {selection.kind === "place" && selection.id === "context" && <ContextPage mates={liveMates} onManage={() => openSettings("memory")} />}
          {selection.kind === "place" && selection.id === "friends" && <FriendsPage myEmail={email ?? ""} />}
          {repo && (
            <RepoPage
              key={repo.id}
              place={repo}
              runs={code.runs.filter((row) => row.placeId === repo.id)}
              mateName={coder.name}
              draft={codeDrafts[`repo:${repo.id}`] ?? ""}
              onDraft={(text) => setCodeDrafts({ ...codeDrafts, [`repo:${repo.id}`]: text })}
              onStart={repo.kind === "project" ? (task, mode) => startRun(repo.id, task, mode) : null}
              onOpenRun={openRun}
              composerRef={composerRef}
            />
          )}
          {runId && (
            <RunView
              key={runId}
              runId={runId}
              row={runRow}
              placeName={placeOf(runRow?.placeId)?.name ?? ""}
              mate={coder}
              panels={panels}
              onPanels={changePanels}
              workbench={codingOn}
              draft={codeDrafts[runId] ?? ""}
              onDraft={(text) => setCodeDrafts({ ...codeDrafts, [runId]: text })}
              onFollowUp={placeOf(runRow?.placeId)?.kind === "project" ? (text, mode) => startRun(runRow!.placeId, text, mode) : null}
              composerRef={composerRef}
            />
          )}
        </main>
        {/* Last in the shell on purpose: Electron's window-drag areas ignore z-index and the later
            element wins, so the page header's drag area would otherwise swallow the sidebar toggle
            once the sidebar is hidden and the header slides under it. */}
        <TitleBar
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
          inert={compact && Boolean(chat && side)}
        />
      </div>
      {(() => {
        const target = editing ? chats.find((candidate) => candidate.id === editing) : undefined;
        if (!target) return null;
        const mate = allMates.find((candidate) => candidate.id === target.leadId);
        return target.kind === "group" ? (
          <NewGroupDialog
            open
            onOpenChange={(open) => !open && setEditing(null)}
            mates={allMates}
            initial={{ title: target.title, mateIds: target.mateIds }}
            onCreate={async ({ title, mateIds }) => {
              const leadId = mateIds.includes(target.leadId) ? target.leadId : mateIds[0]!;
              const error = await actions.updateGroup(target.id, { title, mateIds, leadId });
              if (!error) setEditing(null);
              return error;
            }}
          />
        ) : mate ? (
          <NewMateDialog
            open
            onOpenChange={(open) => !open && setEditing(null)}
            initial={{ name: mate.name, role: mate.role, shape: mate.shape, color: mate.color }}
            onCreate={async (changes) => {
              const error = await actions.updateMate(mate.id, changes);
              if (!error) setEditing(null);
              return error;
            }}
          />
        ) : null;
      })()}
      <NewMateDialog open={creating === "mate"} onOpenChange={(open) => setCreating(open ? "mate" : null)} onCreate={createMate} />
      <NewGroupDialog open={creating === "group"} onOpenChange={(open) => setCreating(open ? "group" : null)} mates={allMates} onCreate={createGroup} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} activityMode={activityMode} onActivityMode={changeActivityMode} you={you} onSignOut={onSignOut} mates={Object.values(liveMates)} codingShown={codingOn} section={settingsSection} />
    </>
  );
}
