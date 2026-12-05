import { markChatNavigation } from "./chat-timing";
import { plainPreview } from "../components/rich-text/markdown-text";
import { MaterialIcons } from "@expo/vector-icons";
import { useAui } from "@assistant-ui/react-native";
import { useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { ActionSheetIOS, Alert, FlatList, Keyboard, Platform, Pressable, RefreshControl, Text, View } from "react-native";
import { haptic } from "../haptics";
import { useChats, useMateActions, useMates, type ChatSummary } from "../mates/data";
import { GroupAvatar, MateAvatar } from "../mates/mate-avatar";
import { ChatIcon } from "./chat-icon";
import { ChatContextMenu, type ChatContextAction } from "./chat-context-menu";
import { sortInboxChats } from "./inbox-order";
import { SwipeRow, type SwipeAction } from "./swipe-row";

type Colors = { foreground: string; mutedForeground: string; muted: string; border: string; background: string };

/** iOS's own swipe colours, so the buttons feel native: pin, more, remove. */
const SWIPE = { pin: "#FF9500", more: "#8E8E93", remove: "#FF3B30" } as const;
type Row = { type: "chat"; chat: ChatSummary } | { type: "section"; title: string } | { type: "earlier"; count: number };

const isPeople = (chat: ChatSummary) => chat.kind === "mate" || chat.kind === "group";
const isPinnedMate = (chat: ChatSummary) => chat.kind === "mate" && !!chat.pinnedAt;
const nameOf = (chat: ChatSummary) => (chat.kind === "mate" ? chat.mate?.name ?? chat.title : chat.title);

/** "14:05" today, "Yesterday", a weekday this week, otherwise "12 Nov". */
export function shortTime(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const days = Math.floor((new Date(now.toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86_400_000);
  if (days <= 0) return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: "short" });
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function previewLine(chat: ChatSummary) {
  if (!chat.preview) return chat.kind === "group" ? `${chat.members.length} mates` : "Say hello";
  const { from } = chat.preview;
  const text = plainPreview(chat.preview.text);
  if (from === "you") return `You: ${text}`;
  return chat.kind === "group" ? `${from}: ${text}` : text;
}

/**
 * iOS actions feed the native preview menu; Android keeps its native alert dialog. Android's
 * dialog has no text prompt, so "Edit" opens the profile where the name can be changed.
 */
function useRowMenu(onNavigate: () => void, onSelectMate: (mateId: string) => void) {
  const aui = useAui();
  const router = useRouter();
  const mates = useMates();
  const actions = useMateActions();
  const fail = (error: Error) => Alert.alert("Couldn’t update", error.message);
  // A deleted conversation that is open falls back to Cooper rather than a dead chat.
  const leave = (deletedChatId: string) => {
    const cooper = mates.data?.mates.find((m) => m.isDefault);
    if (cooper && aui.threadListItem.getState().remoteId === deletedChatId) void aui.threads.switchToThread(cooper.chatId);
  };
  const actionsFor = (chat: ChatSummary): ChatContextAction[] => {
    const group = chat.kind === "group";
    const isMate = chat.kind === "mate";
    const mateId = chat.mate?.id;
    const isDefault = !group && !!mates.data?.mates.find((m) => m.id === mateId)?.isDefault;
    const name = nameOf(chat);
    const profile = group ? `/group/${chat.id}` : `/mate/${mateId}`;
    const edit = () => {
      onNavigate();
      router.push(profile as never);
    };
    const rename = () =>
      Alert.prompt(
        `Rename ${name}`,
        undefined,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Save",
            onPress: (value?: string) => {
              const next = value?.trim();
              if (!next || next === name) return;
              if (group) actions.updateGroup.mutate({ chatId: chat.id, name: next }, { onError: fail });
              else if (mateId) actions.updateMate.mutate({ id: mateId, name: next }, { onError: fail });
            },
          },
        ],
        "plain-text",
        name,
      );
    const remove = () =>
      Alert.alert(
        group ? `Delete ${name}?` : `Remove ${name}?`,
        group ? "The group conversation and its mission are deleted. Your mates and their own chats stay." : "Your conversation with them is deleted too, and they leave any groups. This can’t be undone.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: group ? "Delete" : "Remove",
            style: "destructive",
            onPress: () => {
              const handlers = { onSuccess: () => leave(chat.id), onError: fail };
              if (group) actions.deleteGroup.mutate(chat.id, handlers);
              else if (mateId) actions.deleteMate.mutate(mateId, handlers);
            },
          },
        ],
      );
    const togglePin = () => actions.setChatPinned.mutate({ chatId: chat.id, pinned: !chat.pinnedAt }, { onError: fail });
    return [
      ...(isMate && mateId ? [{ title: "Select", icon: "checkmark.circle" as const, onPress: () => onSelectMate(mateId) }] : []),
      ...(isMate ? [{ title: chat.pinnedAt ? "Unpin from top" : "Pin to top", icon: chat.pinnedAt ? "pin.slash" as const : "pin" as const, onPress: togglePin }] : []),
      { title: "Rename", icon: "pencil", onPress: rename },
      { title: "Edit details", icon: "info.circle", onPress: edit },
      ...(!isDefault ? [{ title: group ? "Delete group" : "Remove mate", icon: "trash" as const, onPress: remove, destructive: true }] : []),
    ];
  };
  const openMenu = (chat: ChatSummary) => {
    if (Platform.OS === "ios") return;
    const menu = actionsFor(chat);
    haptic.medium();
    Alert.alert(nameOf(chat), undefined, [
      ...(chat.kind === "mate" ? [
        { text: "Select", onPress: menu.find((item) => item.title === "Select")?.onPress },
        { text: chat.pinnedAt ? "Unpin from top" : "Pin to top", onPress: menu.find((item) => item.title === (chat.pinnedAt ? "Unpin from top" : "Pin to top"))?.onPress },
      ] : []),
      { text: "Edit", onPress: menu.find((item) => item.title === "Edit details")?.onPress },
      ...(!mates.data?.mates.find((mate) => mate.id === chat.mate?.id)?.isDefault ? [{ text: chat.kind === "group" ? "Delete" : "Remove", style: "destructive" as const, onPress: menu.find((item) => item.destructive)?.onPress }] : []),
      { text: "Cancel", style: "cancel" as const },
    ]);
  };
  /** Every action but the swipe's own (pin, remove), as the system's action sheet. */
  const openMore = (chat: ChatSummary) => {
    const more = actionsFor(chat).filter((action) => action.icon !== "pin" && action.icon !== "pin.slash" && !action.destructive);
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: nameOf(chat), options: [...more.map((action) => action.title), "Cancel"], cancelButtonIndex: more.length },
        (index) => more[index]?.onPress(),
      );
      return;
    }
    Alert.alert(nameOf(chat), undefined, [...more.map((action) => ({ text: action.title, onPress: action.onPress })), { text: "Cancel", style: "cancel" as const }]);
  };
  /** Swipe right to pin or unpin a mate; swipe left for More and Remove. */
  const swipesFor = (chat: ChatSummary): { leading: SwipeAction[]; trailing: SwipeAction[] } => {
    const actions = actionsFor(chat);
    const pin = actions.find((action) => action.icon === "pin" || action.icon === "pin.slash");
    const remove = actions.find((action) => action.destructive);
    return {
      leading: pin ? [{ label: chat.pinnedAt ? "Unpin" : "Pin", icon: chat.pinnedAt ? "unpin" : "pin", color: SWIPE.pin, onPress: pin.onPress }] : [],
      trailing: [
        ...(remove ? [{ label: chat.kind === "group" ? "Delete" : "Remove", icon: "delete" as const, color: SWIPE.remove, onPress: remove.onPress }] : []),
        { label: "More", icon: "more", color: SWIPE.more, onPress: () => openMore(chat) },
      ],
    };
  };
  return { actionsFor, openMenu, swipesFor };
}

/** A chat row's height: the 46pt avatar and 8pt above and below. */
const ROW_HEIGHT = 62;

function ChatRow({ chat, isLeadMate, colors, rowWidth, onPress, onLongPress, actions, selecting = false, selected = false }: { chat: ChatSummary; isLeadMate: boolean; colors: Colors; rowWidth: number; onPress: () => void; onLongPress: () => void; actions: ChatContextAction[]; selecting?: boolean; selected?: boolean }) {
  const name = nameOf(chat);
  return (
    <ChatContextMenu
      preview={
        <View style={{ width: 310, padding: 18, gap: 16, borderRadius: 24, backgroundColor: colors.muted }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            {chat.kind === "group" ? <GroupAvatar gradients={chat.members.map((m) => m.gradient)} shapes={chat.members.map((m) => m.shape)} size={54} /> : <MateAvatar gradient={chat.mate?.gradient} shape={chat.mate?.shape} size={54} still />}
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <View style={{ minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foreground, fontFamily: "DMSans_600SemiBold", fontSize: 18 }}>{name}</Text>
                {isLeadMate && <MaterialIcons name="verified" size={17} color="#D4A64A" accessibilityLabel="Lead mate" />}
              </View>
              {chat.preview && <Text style={{ color: colors.mutedForeground, fontFamily: "DMSans_400Regular", fontSize: 12 }}>{shortTime(chat.preview.at)}</Text>}
            </View>
          </View>
          <View style={{ padding: 14, borderRadius: 18, backgroundColor: colors.border }}>
            <Text selectable style={{ color: colors.foreground, fontFamily: "DMSans_400Regular", fontSize: 15, lineHeight: 21 }}>{previewLine(chat)}</Text>
          </View>
        </View>
      }
      actions={selecting ? [] : actions}
      active={!selecting}
      size={rowWidth ? { width: rowWidth, height: ROW_HEIGHT } : undefined}
    >
      <Pressable
        accessibilityRole={selecting && chat.kind === "mate" ? "checkbox" : "button"}
        accessibilityState={selecting && chat.kind === "mate" ? { checked: selected } : undefined}
        accessibilityLabel={selecting && chat.kind === "mate" ? `${name}${selected ? ", selected" : ""}` : `Open chat with ${name}${isLeadMate ? ", lead mate" : ""}`}
        accessibilityHint={selecting && chat.kind === "mate" ? "Tap to select or deselect this mate" : selecting ? "Selection mode is active" : "Long press to preview and manage this chat"}
        {...(Platform.OS === "ios" || selecting ? {} : {
          accessibilityActions: [{ name: "longpress" as const, label: "Pin or manage chat" }],
          onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => event.nativeEvent.actionName === "longpress" && onLongPress(),
        })}
        onPress={onPress}
        disabled={selecting && chat.kind === "group"}
        onLongPress={Platform.OS === "ios" || selecting ? undefined : onLongPress}
        delayLongPress={350}
        style={({ pressed }) => ({ width: rowWidth || "100%", minHeight: ROW_HEIGHT, alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 16, backgroundColor: selected || pressed ? colors.muted : "transparent", opacity: selecting && chat.kind === "group" ? 0.58 : 1 })}
      >
        {selecting && chat.kind === "mate" && (
          <View accessibilityElementsHidden style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: selected ? colors.foreground : colors.border, backgroundColor: selected ? colors.foreground : "transparent", alignItems: "center", justifyContent: "center" }}>
            {selected && <ChatIcon name="check" color={colors.muted} size={13} />}
          </View>
        )}
        {chat.kind === "group" ? <GroupAvatar gradients={chat.members.map((m) => m.gradient)} shapes={chat.members.map((m) => m.shape)} size={46} /> : <MateAvatar gradient={chat.mate?.gradient} shape={chat.mate?.shape} size={46} still />}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ width: "100%", minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foreground, fontFamily: "DMSans_600SemiBold", fontSize: 16 }}>{name}</Text>
              {isLeadMate && <MaterialIcons name="verified" size={16} color="#D4A64A" accessibilityLabel="Lead mate" />}
            </View>
            {chat.preview && <Text numberOfLines={1} style={{ flexShrink: 0, marginLeft: 8, color: colors.mutedForeground, fontFamily: "DMSans_400Regular", fontSize: 12, textAlign: "right" }}>{shortTime(chat.preview.at)}</Text>}
          </View>
          <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontFamily: "DMSans_400Regular", fontSize: 14 }}>{previewLine(chat)}</Text>
        </View>
      </Pressable>
    </ChatContextMenu>
  );
}

function EarlierRow({ chat, colors, onPress }: { chat: ChatSummary; colors: Colors; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${chat.title}`}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", paddingHorizontal: 6, borderRadius: 14, backgroundColor: pressed ? colors.muted : "transparent" })}
    >
      <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: "DMSans_400Regular", fontSize: 16 }}>{chat.title}</Text>
    </Pressable>
  );
}

/**
 * The inbox's people: mates and groups by most recent message, then the user's earlier chats
 * from before mates existed. Reads its own query so it refreshes quietly whenever it opens.
 */
export function MatesList({ open, query, colors, onSelect }: { open: boolean; query: string; colors: Colors; onSelect: () => void }) {
  const aui = useAui();
  const router = useRouter();
  const chats = useChats();
  const mates = useMates();
  const leadMateId = mates.data?.mates.find((mate) => mate.isDefault)?.id;
  const [showEarlier, setShowEarlier] = useState(false);
  const [selectedMateIds, setSelectedMateIds] = useState<string[]>([]);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [rowWidth, setRowWidth] = useState(0);
  const { refetch } = chats;
  useEffect(() => {
    if (open) void refetch();
  }, [open, refetch]);

  const refreshFromPull = async () => {
    setPullRefreshing(true);
    try {
      await refetch();
    } finally {
      setPullRefreshing(false);
    }
  };

  const q = query.trim().toLowerCase();
  const selecting = selectedMateIds.length > 0;
  const startSelecting = (mateId: string) => setSelectedMateIds([mateId]);
  const toggleMate = (mateId: string) => {
    if (!selectedMateIds.includes(mateId) && selectedMateIds.length >= 8) {
      Alert.alert("Group limit reached", "A group can have up to 8 mates.");
      return;
    }
    setSelectedMateIds((current) => current.includes(mateId) ? current.filter((id) => id !== mateId) : [...current, mateId]);
  };
  const matches = (chat: ChatSummary) => !q || `${nameOf(chat)} ${chat.preview?.text ?? ""}`.toLowerCase().includes(q);
  const all = sortInboxChats((chats.data ?? []).filter(matches));
  const pinned = all.filter(isPinnedMate);
  const people = all.filter((chat) => isPeople(chat) && !isPinnedMate(chat));
  const earlier = all.filter((chat) => !isPeople(chat));
  // A search shows every match; otherwise earlier chats stay folded away.
  const expanded = showEarlier || !!q;
  const rows: Row[] = [
    ...(pinned.length ? [{ type: "section" as const, title: "Pinned" }, ...pinned.map((chat) => ({ type: "chat" as const, chat }))] : []),
    ...people.map((chat) => ({ type: "chat" as const, chat })),
    ...(earlier.length ? [{ type: "earlier" as const, count: earlier.length }] : []),
    ...(expanded ? earlier.map((chat) => ({ type: "chat" as const, chat })) : []),
  ];
  const { actionsFor, openMenu, swipesFor } = useRowMenu(onSelect, startSelecting);
  const openChat = (id: string) => {
    markChatNavigation();
    Keyboard.dismiss();
    void aui.threads.switchToThread(id);
    onSelect();
  };

  if (!chats.data) {
    const retryable = chats.isError || chats.fetchStatus === "paused";
    const message = chats.isError
      ? "Couldn’t load your recent chats. Tap to retry."
      : chats.fetchStatus === "paused"
        ? "Waiting for a connection. Tap to retry."
        : "Loading your recent chats…";
    return (
      <Pressable
        accessibilityRole={retryable ? "button" : undefined}
        disabled={!retryable}
        onPress={() => void refetch()}
        style={{ paddingTop: 6 }}
      >
        <Text style={{ color: retryable ? colors.foreground : colors.mutedForeground, fontFamily: "DMSans_400Regular", fontSize: 15 }}>
          {message}
        </Text>
      </Pressable>
    );
  }

  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => row.type === "chat" ? row.chat.id : row.type === "section" ? `section:${row.title}` : "earlier"}
      style={{ flex: 1, width: "100%" }}
      contentContainerStyle={{ width: "100%", alignItems: "stretch", paddingBottom: 14, gap: 2 }}
      onLayout={(event) => setRowWidth(Math.round(event.nativeEvent.layout.width))}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={selecting ? (
        <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 6, marginBottom: 6 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel selection" onPress={() => setSelectedMateIds([])} hitSlop={8}>
            <Text style={{ color: colors.mutedForeground, fontFamily: "DMSans_500Medium", fontSize: 15 }}>Cancel</Text>
          </Pressable>
          <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground, fontFamily: "DMSans_600SemiBold", fontSize: 14 }}>{selectedMateIds.length} selected</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: selectedMateIds.length < 2 }}
            disabled={selectedMateIds.length < 2}
            onPress={() => {
              router.push({ pathname: "/new-mate", params: { mode: "group", mateIds: selectedMateIds.join(",") } });
              setSelectedMateIds([]);
            }}
            hitSlop={8}
          >
            <Text style={{ color: selectedMateIds.length < 2 ? colors.mutedForeground : colors.foreground, opacity: selectedMateIds.length < 2 ? 0.55 : 1, fontFamily: "DMSans_600SemiBold", fontSize: 15 }}>Create group</Text>
          </Pressable>
        </View>
      ) : null}
      refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void refreshFromPull()} />}
      ListEmptyComponent={<Text style={{ color: colors.mutedForeground, fontSize: 15, paddingTop: 6 }}>{q ? "No matches." : "No recent chats yet."}</Text>}
      renderItem={({ item }) =>
        item.type === "section" ? (
          <Text accessibilityRole="header" style={{ color: colors.mutedForeground, fontFamily: "DMSans_600SemiBold", fontSize: 13, paddingTop: 4, paddingBottom: 6, paddingHorizontal: 6 }}>{item.title}</Text>
        ) : item.type === "earlier" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setShowEarlier((value) => !value)}
            style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 18, paddingBottom: 8, paddingHorizontal: 6 }}
          >
            <Text style={{ color: colors.foreground, fontFamily: "DMSans_600SemiBold", fontSize: 15 }}>Earlier chats · {item.count}</Text>
            <View style={{ transform: [{ rotate: expanded ? "90deg" : "0deg" }] }}>
              <ChatIcon name="next" color={colors.mutedForeground} size={16} />
            </View>
          </Pressable>
        ) : isPeople(item.chat) ? (
          <SwipeRow {...swipesFor(item.chat)} enabled={!selecting} background={colors.background}>
          <ChatRow
            chat={item.chat}
            isLeadMate={item.chat.kind === "mate" && item.chat.mate?.id === leadMateId}
            colors={colors}
            rowWidth={rowWidth}
            selecting={selecting}
            selected={item.chat.kind === "mate" && !!item.chat.mate?.id && selectedMateIds.includes(item.chat.mate.id)}
            onPress={() => selecting
              ? item.chat.kind === "mate" && item.chat.mate?.id ? toggleMate(item.chat.mate.id) : undefined
              : openChat(item.chat.id)}
            onLongPress={() => openMenu(item.chat)}
            actions={actionsFor(item.chat)}
          />
          </SwipeRow>
        ) : (
          <EarlierRow chat={item.chat} colors={colors} onPress={() => openChat(item.chat.id)} />
        )
      }
    />
  );
}
