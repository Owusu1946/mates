import { useAui } from "@assistant-ui/react-native";
import { useAuth } from "@clerk/expo";
import type { WorkflowCard } from "@expojet/api-contract";
import { buildAppDocument, createAppBridge, type AppBridge, type AppUse } from "@muse-clone/pages";
import { useQuery } from "@tanstack/react-query";
import { fetch } from "expo/fetch";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Modal, Pressable, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { SafeAreaView } from "react-native-safe-area-context";
import { runRequest } from "../chat/background-chat";
import { resolveApiUrl } from "../chat/chat-model";
import { ChatIcon } from "../chat/chat-icon";
import { ShimmerText } from "../chat/shimmer-text";
import type { AppPageThreadMode } from "../chat/message-tool-siblings";
import { useTheme } from "../theme/provider";
import { usePageActions } from "./use-page";

const CHAT_EMBED_MAX = 220;


type AppView = { pageId: string; version: number; title: string; height: number | null; uses: { uses: AppUse[]; apps: { app: string; tools: string[] }[] }; doc: string };

function useAppView(pageId: string | undefined) {
  const { getToken, userId } = useAuth();
  return useQuery({
    queryKey: ["page-app", userId, pageId],
    enabled: Boolean(pageId),
    queryFn: () => runRequest<AppView>(getToken, `pages/${pageId}/app`),
    staleTime: 30_000,
  });
}

async function put(getToken: () => Promise<string | null>, path: string, body: unknown) {
  const base = resolveApiUrl();
  const token = await getToken();
  if (!base || !token) throw new Error("Sign in and reconnect to continue.");
  const response = await fetch(`${base}/v1/${path}`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error("That didn’t save.");
}

const heights = new Map<string, number>();

function AppPageView({ view, fill, compact }: { view: AppView; fill?: boolean; compact?: boolean }) {
  const { getToken } = useAuth();
  const aui = useAui();
  const { isDark, colors } = useTheme();
  const webview = useRef<WebView>(null);
  const bridge = useRef<AppBridge | null>(null);
  const engagedUntil = useRef(0);
  const natural = heights.get(view.pageId) ?? view.height ?? 160;
  const [height, setHeight] = useState(natural);
  const frameHeight = fill ? undefined : compact ? Math.min(height, CHAT_EMBED_MAX) : height;
  const base = resolveApiUrl();
  const uri = base ? `${base}${view.doc}` : null;

  if (!bridge.current) {
    const page = `pages/${view.pageId}`;
    bridge.current = createAppBridge({
      theme: isDark ? "dark" : "light",
      platform: "mobile",
      readOnly: false,
      uses: view.uses.uses,
      apps: view.uses.apps,
      adapter: {
        post: (message) => webview.current?.injectJavaScript(`window.__matesReceive&&window.__matesReceive(${JSON.stringify(JSON.stringify(message))});true;`),
        send: async (text) => {
          aui.thread.composer().setText(text);
          aui.thread.composer().send();
        },
        open: (url) => void Linking.openURL(url),
        setContext: (text) => put(getToken, `${page}/context`, { text }),
        state: {
          get: async (key) => (await runRequest<{ value?: unknown }>(getToken, `${page}/state?key=${encodeURIComponent(key)}`)).value,
          set: (key, value) => put(getToken, `${page}/state`, value === undefined ? { key } : { key, value }),
          keys: async () => (await runRequest<{ keys: string[] }>(getToken, `${page}/state`)).keys,
        },
        shared: {
          get: async (key) => (await runRequest<{ value?: unknown }>(getToken, `${page}/shared?key=${encodeURIComponent(key)}`)).value,
          keys: async () => (await runRequest<{ keys: string[] }>(getToken, `${page}/shared`)).keys,
          set: async (key, value) => void (await runRequest(getToken, `${page}/shared`, value === undefined ? { key } : { key, value })),
          append: async (key, item) => void (await runRequest(getToken, `${page}/shared`, { key, item })),
        },
        ask: async (prompt) => (await runRequest<{ text: string }>(getToken, `${page}/ask`, { prompt })).text,
        data: async (name) => (await runRequest<{ value?: unknown }>(getToken, `${page}/data?name=${encodeURIComponent(name)}`)).value,
        callApp: async (app, tool, args) => (await runRequest<{ result: unknown }>(getToken, `${page}/apps/call`, { app, tool, arguments: args })).result,
        resize: (next) => {
          heights.set(view.pageId, next);
          if (!fill) setHeight(next);
        },
        engaged: () => Date.now() < engagedUntil.current,
        now: () => Date.now(),
      },
    });
  }

  useEffect(() => bridge.current?.setTheme(isDark ? "dark" : "light"), [isDark]);

  if (!uri) return null;
  return (
    <View
      style={
        fill
          ? { flex: 1 }
          : { height: frameHeight, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: colors.border }
      }
      onTouchStart={() => (engagedUntil.current = Date.now() + 10_000)}
    >
      <WebView
        ref={webview}
        source={{ uri }}
        style={{ flex: 1, backgroundColor: "transparent" }}
        originWhitelist={["https://*", "http://*"]}
        scrollEnabled={fill || !compact}
        setSupportMultipleWindows={false}
        allowsLinkPreview={false}
        onMessage={(event: WebViewMessageEvent) => {
          try {
            bridge.current?.handle(JSON.parse(event.nativeEvent.data));
          } catch {
          }
        }}
        onShouldStartLoadWithRequest={(request) => {
          if (request.url === uri || request.url.startsWith("about:")) return true;
          if (/^(https?:|mailto:)/i.test(request.url)) void Linking.openURL(request.url);
          return false;
        }}
      />
    </View>
  );
}

const DRAFT_ACCENT = { light: "#007aff", dark: "#0a84ff" };

function AppPageTeaser({ title, onOpen }: { title: string; onOpen: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${title}`}
      onPress={onOpen}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 10,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: 7,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.primary,
        }}
      >
        <ChatIcon name="expand" size={15} color={colors.primaryForeground} />
      </View>
      <Text numberOfLines={1} style={{ flex: 1, fontFamily: "DMSans_500Medium", fontSize: 15, color: colors.text }}>
        {title}
      </Text>
      <ChatIcon name="next" size={16} color={colors.textMuted} />
    </Pressable>
  );
}

function DraftView({ draftId, title }: { draftId: string; title: string }) {
  const { getToken, userId } = useAuth();
  const { colors } = useTheme();
  const draft = useQuery({
    queryKey: ["page-draft", userId, draftId],
    queryFn: () => runRequest<{ html: string }>(getToken, `page-drafts/${encodeURIComponent(draftId)}`, undefined, undefined, { quietNotFound: true }),
    refetchInterval: 700,
    retry: false,
    gcTime: 0,
  }).data;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ height: CHAT_EMBED_MAX, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
        {draft?.html ? (
          <WebView
            source={{ html: buildAppDocument(draft.html, { accent: DRAFT_ACCENT }) }}
            javaScriptEnabled={false}
            scrollEnabled={false}
            originWhitelist={["about:*"]}
            onShouldStartLoadWithRequest={(request) => request.url.startsWith("about:")}
            style={{ flex: 1, backgroundColor: "transparent" }}
          />
        ) : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        )}
      </View>
      <ShimmerText text={`Building ${title}…`} active style={{ fontFamily: "DMSans_500Medium", fontSize: 13, color: colors.textMuted }} />
    </View>
  );
}

export function AppPageCard({ state, threadMode = "compact" }: { state: WorkflowCard; threadMode?: AppPageThreadMode }) {
  const { colors } = useTheme();
  const page = state.page;
  const view = useAppView(page?.pageId || undefined).data;
  const actions = usePageActions(page?.pageId);
  const [full, setFull] = useState(false);
  const openFull = () => setFull(true);
  if (!page) return null;
  if (page.status === "writing" && page.draftId) return <DraftView draftId={page.draftId} title={page.title} />;
  if (page.status === "failed" || !page.pageId)
    return <Text style={{ fontFamily: "DMSans_500Medium", fontSize: 14, color: colors.textMuted }}>{page.error ?? "The page couldn’t be made."}</Text>;
  const fullModal =
    full &&
    (view ? (
      <Modal animationType="fade" presentationStyle="fullScreen" onRequestClose={() => setFull(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10, gap: 12 }}>
            <Text numberOfLines={1} style={{ flex: 1, fontFamily: "DMSans_600SemiBold", fontSize: 16, color: colors.text }}>
              {page.title}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => setFull(false)} hitSlop={10}>
              <Text style={{ fontFamily: "DMSans_500Medium", fontSize: 15, color: colors.text }}>Done</Text>
            </Pressable>
          </View>
          <AppPageView key={`full-${view.version}`} view={view} fill />
        </SafeAreaView>
      </Modal>
    ) : (
      <Modal animationType="fade" transparent onRequestClose={() => setFull(false)}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.2)" }}>
          <ActivityIndicator color={colors.textMuted} />
        </View>
      </Modal>
    ));

  if (threadMode === "teaser") {
    return (
      <>
        <AppPageTeaser title={page.title} onOpen={openFull} />
        {fullModal}
      </>
    );
  }
  const compact = threadMode === "compact";
  return (
    <View style={{ gap: 6, opacity: page.status === "editing" ? 0.6 : 1 }}>
      {view ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Open ${page.title} full screen`} onPress={openFull}>
          <AppPageView key={view.version} view={view} compact={compact} />
        </Pressable>
      ) : (
        <View style={{ height: Math.min(page.height ?? 160, CHAT_EMBED_MAX), borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
          <ActivityIndicator color={colors.textMuted} />
        </View>
      )}
      {view && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 2 }}>
          <Pressable accessibilityRole="button" onPress={openFull} hitSlop={8}>
            <Text style={{ fontFamily: "DMSans_500Medium", fontSize: 13, color: colors.textMuted }}>Open</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void actions.share(page.title)} hitSlop={8}>
            <Text style={{ fontFamily: "DMSans_500Medium", fontSize: 13, color: colors.textMuted }}>Share</Text>
          </Pressable>
        </View>
      )}
      {fullModal}
    </View>
  );
}
