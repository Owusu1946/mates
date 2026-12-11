import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ChatIcon } from "./chat-icon";
import { MateAvatar } from "../mates/mate-avatar";
import { AppLogo } from "../connections/app-connection";
import { type ChatPalette } from "./chat-colors";
import type { ComposerMentions } from "./use-composer-mentions";

export function ComposerMentionMenu({
  mentions,
  colors,
}: {
  mentions: ComposerMentions;
  colors: ChatPalette;
}) {
  const {
    collaborators,
    removeCollaborator,
    mentionMatch,
    mentionWeb,
    mentionChief,
    mentionApps,
    mentionMates,
    currentChat,
    selectedMates,
    selectedChief,
    selectedApp,
    searchOn,
    selectWeb,
    selectChief,
    selectMate,
    selectApp,
  } = mentions;
  return (
    <>
      {collaborators.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8, paddingHorizontal: 4, paddingBottom: 8 }}
        >
          {collaborators.map((mate) => (
            <Pressable
              key={mate.id}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${mate.name} from this chat`}
              onPress={() => removeCollaborator(mate.id)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingLeft: 4,
                paddingRight: 8,
                paddingVertical: 4,
                borderRadius: 16,
                backgroundColor: colors.muted,
              }}
            >
              <MateAvatar gradient={mate.gradient} shape={mate.shape} size={22} still />
              <Text
                style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13 }}
              >
                {mate.name}
              </Text>
              <ChatIcon name="close" color={colors.mutedForeground} size={14} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      {mentionMatch && (mentionWeb || mentionChief || mentions.apps || mentionMates.length > 0) && (
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom:
              (collaborators.length ? 112 : 72) +
              (selectedMates.length || selectedChief || selectedApp || searchOn ? 38 : 0),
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
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 284 }}>
              {currentChat?.kind === "mate" && mentionMates.length > 0 && (
                <Text
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    color: colors.mutedForeground,
                    fontFamily: "DMSans_400Regular",
                    fontSize: 12,
                    lineHeight: 16,
                  }}
                >
                  Mentioning a mate shares this conversation with them.
                </Text>
              )}
              {mentionWeb && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Search the web"
                  onPress={selectWeb}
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
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: colors.muted,
                    }}
                  >
                    <ChatIcon name="globe" color={colors.foreground} size={19} />
                  </View>
                  <View>
                    <Text
                      style={{
                        color: colors.foreground,
                        fontFamily: "DMSans_500Medium",
                        fontSize: 15,
                      }}
                    >
                      Web search
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
                      Look it up on the web
                    </Text>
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
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: colors.muted,
                    }}
                  >
                    <ChatIcon name="sparkles" color={colors.foreground} size={18} />
                  </View>
                  <View>
                    <Text
                      style={{
                        color: colors.foreground,
                        fontFamily: "DMSans_500Medium",
                        fontSize: 15,
                      }}
                    >
                      Chief of Staff
                    </Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
                      Ask the mates in this chat
                    </Text>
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
                  <Text
                    style={{
                      color: colors.foreground,
                      fontFamily: "DMSans_500Medium",
                      fontSize: 15,
                    }}
                  >
                    {mate.name}
                  </Text>
                </Pressable>
              ))}
              {mentionApps.map((app) => (
                <Pressable
                  key={app.slug}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${app.name}`}
                  onPress={() => selectApp(app)}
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
                  <Text
                    style={{
                      color: colors.foreground,
                      fontFamily: "DMSans_500Medium",
                      fontSize: 15,
                    }}
                  >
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
    </>
  );
}
