import { useAuth } from "@clerk/expo";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { ChatIcon } from "../../src/chat/chat-icon";
import { openApp, type OpenedApp } from "../../src/code/open-app";
import { haptic } from "../../src/haptics";
import { useTheme } from "../../src/theme/provider";

const originOf = (url: string) => url.match(/^https?:\/\/[^/]+/)?.[0] ?? "";

/**
 * What a mate built, open full screen: a cloud project's app, started if it isn't running (and
 * started fresh when a run has changed it since). A project on a computer opens there instead.
 */
export default function AppViewScreen() {
  const { projectId, name } = useLocalSearchParams<{ projectId: string; name?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { getToken } = useAuth();
  const [opened, setOpened] = useState<OpenedApp | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  const open = useCallback(() => {
    setOpened(null);
    setProblem(null);
    setAttempt((count) => count + 1);
  }, []);

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    openApp(getToken, projectId).then(
      (result) => live && setOpened(result),
      (error: unknown) => live && setProblem(error instanceof Error ? error.message : "It couldn't start."),
    );
    return () => {
      live = false;
    };
  }, [getToken, projectId, attempt]);

  const link = opened?.place === "cloud" ? opened.link : null;
  const title = name || "Your app";

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 12, paddingBottom: 8, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 0.5, borderBottomColor: colors.border }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={() => router.back()} style={{ padding: 6 }}>
          <ChatIcon name="close" color={colors.text} size={22} />
        </Pressable>
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 15.5 }}>{title}</Text>
          <Text style={{ color: colors.textMuted, fontFamily: "DMSans_400Regular", fontSize: 12 }}>{link ? "Only you can see this" : problem ? "Didn't start" : opened ? "On your computer" : "Starting…"}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Start it again" hitSlop={10} disabled={!opened && !problem} onPress={() => (haptic.light(), open())} style={{ padding: 6, opacity: opened || problem ? 1 : 0.4 }}>
          <ChatIcon name="reload" color={colors.text} size={21} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Open in your browser" hitSlop={10} disabled={!link} onPress={() => link && void WebBrowser.openBrowserAsync(link)} style={{ padding: 6, opacity: link ? 1 : 0.4 }}>
          <ChatIcon name="globe" color={colors.text} size={21} />
        </Pressable>
      </View>

      <View style={{ flex: 1 }}>
        {link ? (
          <WebView
            key={link}
            source={{ uri: link }}
            style={{ flex: 1, backgroundColor: colors.background }}
            originWhitelist={["https://*", "http://*"]}
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => setLoading(false)}
            setSupportMultipleWindows={false}
            allowsLinkPreview={false}
            sharedCookiesEnabled
            onShouldStartLoadWithRequest={(request) => {
              // The app's own pages stay here; a link out (a map, WhatsApp) opens where it belongs.
              if (request.url.startsWith(originOf(link)) || request.url.startsWith("about:")) return true;
              void Linking.openURL(request.url);
              return false;
            }}
          />
        ) : null}
        {(!link || loading) && (
          <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", gap: 14, paddingHorizontal: 32, backgroundColor: colors.background }}>
            {problem ? (
              <>
                <Text style={{ color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 15, lineHeight: 21, textAlign: "center" }}>{problem}</Text>
                <Pressable accessibilityRole="button" onPress={open} style={({ pressed }) => ({ height: 38, paddingHorizontal: 18, borderRadius: 19, justifyContent: "center", backgroundColor: colors.text, opacity: pressed ? 0.75 : 1 })}>
                  <Text style={{ color: colors.background, fontFamily: "DMSans_600SemiBold", fontSize: 14 }}>Try again</Text>
                </Pressable>
              </>
            ) : opened?.place === "device" ? (
              <>
                <ChatIcon name="computer" color={colors.text} size={28} />
                <Text style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 17, textAlign: "center" }}>It opened on your computer</Text>
                <Text style={{ color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 14, lineHeight: 20, textAlign: "center" }}>{title} lives in a folder there, so it runs there too. Look for it in Mates on that computer.</Text>
              </>
            ) : (
              <>
                <ActivityIndicator />
                <Text style={{ color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 14, textAlign: "center" }}>{link ? "Loading…" : "Starting it up. This can take a minute the first time."}</Text>
              </>
            )}
          </View>
        )}
      </View>
    </View>
  );
}
