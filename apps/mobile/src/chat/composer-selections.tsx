import { Pressable, ScrollView, Text, View } from "react-native";
import { ChatIcon } from "./chat-icon";
import { MateAvatar } from "../mates/mate-avatar";
import { AppLogo } from "../connections/app-connection";
import { type ChatPalette } from "./chat-colors";
import type { ComposerMentions } from "./use-composer-mentions";

export function ComposerAppSelection({
  mentions,
  colors,
}: {
  mentions: ComposerMentions;
  colors: ChatPalette;
}) {
  const { selectedApp, searchOn, setSelectedApp, setSearchOn } = mentions;
  return (
    <>
      {(selectedApp || searchOn) && (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 2,
          }}
        >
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
                <Text style={{ color: colors.mutedForeground, fontSize: 18, lineHeight: 20 }}>
                  ×
                </Text>
              </Pressable>
            </View>
          )}
          {searchOn && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingLeft: 8,
                paddingRight: 8,
                paddingVertical: 5,
                borderRadius: 16,
                backgroundColor: colors.muted,
              }}
            >
              <ChatIcon name="globe" color={colors.foreground} size={15} />
              <Text
                style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13 }}
              >
                Search
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Turn off web search"
                hitSlop={6}
                onPress={() => setSearchOn(false)}
              >
                <Text style={{ color: colors.mutedForeground, fontSize: 18, lineHeight: 20 }}>
                  ×
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </>
  );
}

export function ComposerMateSelection({
  mentions,
  colors,
}: {
  mentions: ComposerMentions;
  colors: ChatPalette;
}) {
  const {
    selectedMates,
    selectedChief,
    selectedApp,
    searchOn,
    setSelectedMates,
    setSelectedChief,
    setSelectedApp,
    setSearchOn,
  } = mentions;
  return (
    <>
      {(selectedMates.length > 0 || selectedChief || selectedApp || searchOn) && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 6, paddingHorizontal: 4, paddingTop: 2 }}
        >
          {selectedMates.map((mate) => (
            <View
              key={mate.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingLeft: 5,
                paddingRight: 5,
                paddingVertical: 4,
                borderRadius: 16,
                backgroundColor: colors.muted,
              }}
            >
              <MateAvatar gradient={mate.gradient} shape={mate.shape} size={20} still />
              <Text
                numberOfLines={1}
                style={{
                  color: colors.foreground,
                  fontFamily: "DMSans_500Medium",
                  fontSize: 13,
                  maxWidth: 130,
                }}
              >
                {mate.name}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${mate.name} from draft`}
                hitSlop={8}
                onPress={() =>
                  setSelectedMates((current) => current.filter((item) => item.id !== mate.id))
                }
                style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}
              >
                <ChatIcon name="close" color={colors.mutedForeground} size={14} />
              </Pressable>
            </View>
          ))}
          {selectedChief && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 16,
                backgroundColor: colors.muted,
              }}
            >
              <ChatIcon name="sparkles" color={colors.foreground} size={16} />
              <Text
                style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13 }}
              >
                Chief of Staff
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove Chief of Staff from draft"
                hitSlop={8}
                onPress={() => setSelectedChief(false)}
                style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}
              >
                <ChatIcon name="close" color={colors.mutedForeground} size={14} />
              </Pressable>
            </View>
          )}
          {selectedApp && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingLeft: 5,
                paddingRight: 5,
                paddingVertical: 4,
                borderRadius: 16,
                backgroundColor: colors.muted,
              }}
            >
              <AppLogo name={selectedApp.name} logo={selectedApp.logo} size={20} />
              <Text
                numberOfLines={1}
                style={{
                  color: colors.foreground,
                  fontFamily: "DMSans_500Medium",
                  fontSize: 13,
                  maxWidth: 130,
                }}
              >
                {selectedApp.name}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${selectedApp.name} from draft`}
                hitSlop={8}
                onPress={() => setSelectedApp(null)}
                style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}
              >
                <ChatIcon name="close" color={colors.mutedForeground} size={14} />
              </Pressable>
            </View>
          )}
          {searchOn && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 16,
                backgroundColor: colors.muted,
              }}
            >
              <ChatIcon name="globe" color={colors.foreground} size={16} />
              <Text
                style={{ color: colors.foreground, fontFamily: "DMSans_500Medium", fontSize: 13 }}
              >
                Web Search
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Turn off web search"
                hitSlop={8}
                onPress={() => setSearchOn(false)}
                style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}
              >
                <ChatIcon name="close" color={colors.mutedForeground} size={14} />
              </Pressable>
            </View>
          )}
        </ScrollView>
      )}
    </>
  );
}
