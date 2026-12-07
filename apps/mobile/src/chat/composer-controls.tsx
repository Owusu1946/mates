import { AuiIf, useAui } from "@assistant-ui/react-native";
import { Pressable, Text, View } from "react-native";
import { ChatIcon } from "./chat-icon";
import { useAuth } from "@clerk/expo";
import { cancelBackgroundChat } from "./background-chat";
import { ComposerTextInput } from "./composer-input";
import * as Haptics from "expo-haptics";
import { useChatColors, type ChatPalette } from "./chat-colors";
import type { ComposerMentions } from "./use-composer-mentions";

function SendControl({ canSend, onSend }: { canSend: boolean; onSend: () => void }) {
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

export function ComposerControls({
  stopError,
  setStopError,
  mentions,
  uploading,
  isPlusMenuOpen,
  setIsPlusMenuOpen,
  startVoice,
  colors,
}: {
  stopError: string | null;
  setStopError: React.Dispatch<React.SetStateAction<string | null>>;
  mentions: ComposerMentions;
  uploading: boolean;
  isPlusMenuOpen: boolean;
  setIsPlusMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  startVoice: () => Promise<void>;
  colors: ChatPalette;
}) {
  const aui = useAui();
  const { getToken } = useAuth();
  const { canSend, outOfUsage, sendMessage, searchOn, selectedApp, currentMateName } = mentions;
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
        <Pressable
          accessibilityLabel={isPlusMenuOpen ? "Close options" : "More options"}
          accessibilityRole="button"
          hitSlop={6}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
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
        <ComposerTextInput
          concealMentionIds
          maxLength={8000}
          multiline
          blurOnSubmit={false}
          onSubmitWeb={sendMessage}
          placeholder={
            searchOn
              ? "Search the web…"
              : selectedApp
                ? `Ask ${selectedApp.name}…`
                : `Ask ${currentMateName}…`
          }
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
          <SendControl canSend={canSend && !uploading && !outOfUsage} onSend={sendMessage} />
        </AuiIf>
        <AuiIf condition={(state) => state.thread.isRunning}>
          <Pressable
            accessibilityLabel="Stop response"
            accessibilityRole="button"
            onPress={() => {
              const id = aui.threadListItem.getState().remoteId;
              if (id)
                void cancelBackgroundChat(getToken, id).catch(() =>
                  setStopError("Couldn’t reach the server to stop it. It may still finish."),
                );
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
    </>
  );
}
