import { useConnectedMentionApps } from "./use-connected-mention-apps";
import { useAui, useAuiState } from "@assistant-ui/react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@clerk/expo";
import { markSendTapped } from "./chat-timing";
import {
  useCurrentChat,
  useLeaderName,
  useMateActions,
  useMates,
  type ChatSummary,
  type MateSummary,
} from "../mates/data";
import { useToast } from "../components/toast";
import {
  CHIEF_OF_STAFF,
  collaboratorRefreshDue,
  mentionDraft,
  mentionMatesForChat,
  showChiefOfStaff,
  webSearchDraft,
} from "./mention-choices";
import type { AppConnection } from "@expojet/api-contract";
import { useUsage } from "../usage/use-usage";

export function useComposerMentions(uploading: boolean) {
  const aui = useAui();
  const { userId } = useAuth();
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
      ? (currentChat.mate?.name ?? currentChat.title)
      : currentChat?.kind === "group"
        ? currentChat.title
        : leaderName;
  const composerText = useAuiState((state) => state.composer.text);
  const canSend = useAuiState((state) => state.thread.composer.canSend);
  const running = useAuiState((state) => state.thread.isRunning);
  const router = useRouter();
  const { draft, notificationChatId } = useLocalSearchParams<{
    draft?: string;
    notificationChatId?: string;
  }>();
  useEffect(() => {
    if (!draft || notificationChatId) return;
    aui.composer.setText(draft);
    router.setParams({ draft: undefined });
  }, [aui, draft, notificationChatId, router]);
  const taggedCollaborator = useRef(false);
  const sawRunning = useRef(false);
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
  const [searchOn, setSearchOn] = useState(false);
  const sendMessage = () => {
    if (!canSend || uploading || outOfUsage) return;
    const tags = [
      ...selectedMates.map((mate) => mentionDraft("", mate.name, mate.id).trim()),
      selectedChief ? `@${CHIEF_OF_STAFF}` : null,
      selectedApp ? `@${selectedApp.name}` : null,
      searchOn ? "@Web" : null,
    ]
      .filter(Boolean)
      .join(" ");
    if (tags) {
      const text = composerText.trimEnd();
      aui.composer.setText(`${text}${text ? " " : ""}${tags}`);
    }
    if (currentChat?.kind === "mate" && /(?:^|\s)@\S/.test(`${composerText} ${tags}`))
      taggedCollaborator.current = true;
    markSendTapped();
    aui.composer.send();
    setSelectedApp(null);
    setSelectedMates([]);
    setSelectedChief(false);
    setSearchOn(false);
  };
  useEffect(() => {
    const finished = collaboratorRefreshDue(
      sawRunning.current,
      running,
      taggedCollaborator.current,
    );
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
  const mentionApps = (appsQuery.data ?? [])
    .filter((app) => `${app.name} ${app.slug}`.toLowerCase().includes(mentionQuery))
    .slice(0, 6);
  const mentionWeb =
    !searchOn && ("web search".includes(mentionQuery) || "search".startsWith(mentionQuery));
  const collaborators = currentChat?.kind === "mate" ? (currentChat.collaborators ?? []) : [];
  const selectMate = (mate: MateSummary) => {
    aui.composer.setText(webSearchDraft(composerText));
    setSelectedMates((current) =>
      current.some((item) => item.id === mate.id) ? current : [...current, mate],
    );
  };
  const selectChief = () => {
    aui.composer.setText(webSearchDraft(composerText));
    setSelectedChief(true);
  };
  const collaboratorRemoval = useRef(Promise.resolve());
  const removeCollaborator = (mateId: string) => {
    if (!currentChat) return;
    const chatId = currentChat.id;
    collaboratorRemoval.current = collaboratorRemoval.current
      .catch(() => undefined)
      .then(async () => {
        const key = ["chats", userId] as const;
        const previous = queryClient.getQueryData<ChatSummary[]>(key);
        const listed = previous?.find((row) => row.id === chatId)?.collaborators ?? collaborators;
        const mateIds = listed.filter((mate) => mate.id !== mateId).map((mate) => mate.id);
        queryClient.setQueryData<ChatSummary[]>(key, (rows) =>
          rows?.map((row) =>
            row.id === chatId
              ? {
                  ...row,
                  collaborators: (row.collaborators ?? []).filter((mate) => mate.id !== mateId),
                }
              : row,
          ),
        );
        try {
          await actions.setCollaborators.mutateAsync({ chatId, mateIds });
        } catch {
          queryClient.setQueryData(key, previous);
          toast.show({ message: "Couldn’t remove that mate.", tone: "error" });
        }
      });
  };
  const selectWeb = () => {
    aui.composer.setText(webSearchDraft(composerText));
    setSearchOn(true);
  };
  const selectApp = (app: AppConnection) => {
    const at = composerText.lastIndexOf("@");
    const prefix = composerText.slice(0, at).trimEnd();
    aui.composer.setText(prefix ? `${prefix} ` : "");
    setSelectedApp(app);
  };
  return {
    apps: appsQuery.data,
    currentChat,
    currentMateName,
    composerText,
    canSend,
    outOfUsage,
    selectedApp,
    setSelectedApp,
    selectedMates,
    setSelectedMates,
    selectedChief,
    setSelectedChief,
    searchOn,
    setSearchOn,
    mentionMatch,
    mentionChief,
    mentionWeb,
    mentionApps,
    mentionMates,
    collaborators,
    selectMate,
    selectChief,
    selectApp,
    selectWeb,
    removeCollaborator,
    sendMessage,
  };
}

export type ComposerMentions = ReturnType<typeof useComposerMentions>;
