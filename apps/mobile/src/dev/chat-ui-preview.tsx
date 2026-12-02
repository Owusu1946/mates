import { useState, type ReactNode } from "react";
import { Alert, Modal, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChatContextMenu, type ChatContextAction } from "../chat/chat-context-menu";
import { ChatIcon } from "../chat/chat-icon";
import { useTheme } from "../theme/provider";

type SampleChat = { id: string; name: string; message: string; time: string; color: string; group?: boolean; verified?: boolean };
const samples: SampleChat[] = [
  { id: "chief", name: "Chief of Staff", message: "I’ve pulled together the launch plan for you.", time: "10:42", color: "#c9a7ff", verified: true },
  { id: "ama", name: "Ama", message: "The first draft is ready when you are.", time: "Yesterday", color: "#ffb7a5" },
  { id: "launch", name: "Product launch", message: "Kojo: Let’s review the checklist tomorrow.", time: "Yesterday", color: "#a7d7c5", group: true },
  { id: "kojo", name: "Kojo", message: "Sounds good. I’ll take the research.", time: "Mon", color: "#f3ce82" },
];

const palette = {
  light: { background: "#ffffff", foreground: "#18181b", muted: "#f4f4f5", mutedForeground: "#71717a", border: "#e4e4e7" },
  dark: { background: "#18181b", foreground: "#fafafa", muted: "#3f3f46", mutedForeground: "#a1a1aa", border: "rgba(255,255,255,0.12)" },
};

export function ChatUiPreview({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { isDark } = useTheme();
  const colors = isDark ? palette.dark : palette.light;
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<string[]>([]);
  const [pinned, setPinned] = useState<string[]>(["chief"]);
  const selecting = selected.length > 0;

  const toggleSelected = (id: string) => setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  const actionsFor = (chat: SampleChat): ChatContextAction[] => [
    ...(!chat.group ? [{ title: "Select", icon: "checkmark.circle" as const, onPress: () => setSelected([chat.id]) }] : []),
    ...(!chat.group ? [{ title: pinned.includes(chat.id) ? "Unpin from top" : "Pin to top", icon: pinned.includes(chat.id) ? "pin.slash" as const : "pin" as const, onPress: () => setPinned((current) => current.includes(chat.id) ? current.filter((id) => id !== chat.id) : [chat.id, ...current]) }] : []),
    { title: "Rename", icon: "pencil", onPress: () => Alert.alert("Preview only", "Rename is disabled in this sample.") },
    { title: "Edit details", icon: "info.circle", onPress: () => Alert.alert("Preview only", "Mate details are not changed in this sample.") },
    { title: chat.group ? "Delete group" : "Remove mate", icon: "trash", destructive: true, onPress: () => Alert.alert("Preview only", "Nothing is removed in this sample.") },
  ];

  const renderAvatar = (chat: SampleChat, size: number) => (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: chat.color, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#25222a", fontSize: size * 0.34, fontWeight: "700" }}>{chat.group ? "2" : chat.name.slice(0, 1)}</Text>
    </View>
  );

  const renderPreview = (chat: SampleChat): ReactNode => (
    <View style={{ width: 310, padding: 18, gap: 16, borderRadius: 24, backgroundColor: colors.muted }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {renderAvatar(chat, 54)}
        <View style={{ flex: 1, gap: 3 }}>
          <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 18, fontWeight: "700" }}>{chat.name}</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>{chat.time}</Text>
        </View>
        {chat.verified && <MaterialIcons name="verified" color="#D4A64A" size={17} />}
      </View>
      <View style={{ padding: 14, borderRadius: 18, backgroundColor: colors.background }}>
        <Text style={{ color: colors.foreground, fontSize: 15, lineHeight: 21 }}>{chat.message}</Text>
      </View>
    </View>
  );

  const pinnedSamples = samples.filter((chat) => pinned.includes(chat.id));
  const otherSamples = samples.filter((chat) => !pinned.includes(chat.id));
  const openAndroidMenu = (chat: SampleChat) => Alert.alert(chat.name, undefined, [
    ...(!chat.group ? [{ text: "Select", onPress: () => setSelected([chat.id]) }, { text: pinned.includes(chat.id) ? "Unpin from top" : "Pin to top", onPress: () => setPinned((current) => current.includes(chat.id) ? current.filter((id) => id !== chat.id) : [chat.id, ...current]) }] : []),
    { text: "Edit", onPress: () => Alert.alert("Preview only", "Mate details are not changed in this sample.") },
    { text: chat.group ? "Delete" : "Remove", style: "destructive", onPress: () => Alert.alert("Preview only", "Nothing is removed in this sample.") },
    { text: "Cancel", style: "cancel" },
  ]);
  const renderSampleChat = (chat: SampleChat) => {
    const isSelected = selected.includes(chat.id);
    const row = (
      <Pressable
        accessibilityRole={selecting && !chat.group ? "checkbox" : "button"}
        accessibilityState={selecting && !chat.group ? { checked: isSelected } : undefined}
        accessibilityLabel={chat.name}
        disabled={selecting && !!chat.group}
        onPress={() => selecting ? !chat.group && toggleSelected(chat.id) : undefined}
        onLongPress={Platform.OS === "ios" || selecting ? undefined : () => openAndroidMenu(chat)}
        style={({ pressed }) => ({ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 6, paddingVertical: 8, borderRadius: 16, backgroundColor: isSelected || pressed ? colors.muted : "transparent", opacity: selecting && chat.group ? 0.58 : 1 })}
      >
        {selecting && !chat.group && <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: isSelected ? colors.foreground : colors.border, backgroundColor: isSelected ? colors.foreground : "transparent", alignItems: "center", justifyContent: "center" }}>{isSelected && <ChatIcon name="check" color={colors.background} size={13} />}</View>}
        {renderAvatar(chat, 46)}
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foreground, fontSize: 16, fontWeight: "600" }}>{chat.name}</Text>
            {chat.verified && <MaterialIcons name="verified" color="#D4A64A" size={15} />}
            {pinned.includes(chat.id) && !selecting && <MaterialIcons name="push-pin" color={colors.mutedForeground} size={13} />}
          </View>
          <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 14 }}>{chat.message}</Text>
        </View>
        <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>{chat.time}</Text>
      </Pressable>
    );
    return <ChatContextMenu key={chat.id} active={!selecting} preview={renderPreview(chat)} actions={actionsFor(chat)}>{row}</ChatContextMenu>;
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"} onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: Math.max(insets.top, 12) }}>
        <View style={{ height: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20 }}>
          <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 20, fontWeight: "700" }}>Chats · UI preview</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close chat UI preview" onPress={onClose} hitSlop={10} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.muted, alignItems: "center", justifyContent: "center" }}>
            <ChatIcon name="close" color={colors.foreground} size={18} />
          </Pressable>
        </View>
        <Text style={{ paddingHorizontal: 20, paddingBottom: 14, color: colors.mutedForeground, fontSize: 13, lineHeight: 18 }}>
          {selecting ? "Tap mates to select them. Groups are not selectable." : Platform.OS === "ios" ? "Touch and hold a mate to see the native iOS preview menu." : "Touch and hold a mate to try the selection menu."}
        </Text>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: insets.bottom + 24 }}>
          {selecting && (
            <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 6 }}>
              <Pressable accessibilityRole="button" onPress={() => setSelected([])}><Text style={{ color: colors.mutedForeground, fontSize: 15 }}>Cancel</Text></Pressable>
              <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>{selected.length} selected</Text>
              <Pressable accessibilityRole="button" disabled={selected.length < 2} onPress={() => Alert.alert("Preview only", `The group form would open with ${selected.length} mates preselected.`)}>
                <Text style={{ color: colors.foreground, opacity: selected.length < 2 ? 0.45 : 1, fontSize: 15, fontWeight: "700" }}>Create group</Text>
              </Pressable>
            </View>
          )}
          {!!pinnedSamples.length && <Text style={{ paddingHorizontal: 6, paddingTop: 4, paddingBottom: 6, color: colors.mutedForeground, fontSize: 13, fontWeight: "600" }}>Pinned</Text>}
          {pinnedSamples.map(renderSampleChat)}
          {!!otherSamples.length && <Text style={{ paddingHorizontal: 6, paddingTop: pinnedSamples.length ? 18 : 4, paddingBottom: 6, color: colors.mutedForeground, fontSize: 13, fontWeight: "600" }}>Chats</Text>}
          {otherSamples.map(renderSampleChat)}
        </ScrollView>
        <Text style={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 10, color: colors.mutedForeground, fontSize: 11, textAlign: "center" }}>Sample only · actions won’t change your chats</Text>
      </View>
    </Modal>
  );
}
