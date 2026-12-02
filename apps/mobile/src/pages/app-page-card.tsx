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
import { ShimmerText } from "../chat/shimmer-text";
import { useTheme } from "../theme/provider";
import { usePageActions } from "./use-page";

/**
 * A live page a mate wrote, in its reply: the page itself in a web view, sized to its content
 * (48 to 720), and full screen on demand. The page loads from its signed address (no sign-in header
 * reaches it) and talks to the app through the shared bridge, which runs here: the theme, its
 * height, window.mates.send saying it in this chat as you, setContext telling the mate what it
 * shows, and state saved through the API. Links open in the browser.
 */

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

/** Heights pages reported, so a page shown again starts at its own size. */
const heights = new Map<string, number>();

function AppPageView({ view, fill }: { view: AppView; fill?: boolean }) {
  const { getToken } = useAuth();
  const aui = useAui();
  const { isDark, colors } = useTheme();
  const webview = useRef<WebView>(null);
  const bridge = useRef<AppBridge | null>(null);
  const engagedUntil = useRef(0);
  const [height, setHeight] = useState(heights.get(view.pageId) ?? view.height ?? 160);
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
          // The chat's own composer: what the page says goes in as you, as a follow-up does.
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
        // A touch on the page, seen by this view rather than claimed by the page, unlocks its apps for a while.
        engaged: () => Date.now() < engagedUntil.current,
        now: () => Date.now(),
      },
    });
  }

  useEffect(() => bridge.current?.setTheme(isDark ? "dark" : "light"), [isDark]);

  if (!uri) return null;
  return (
    <View
      style={fill ? { flex: 1 } : { height, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}
      onTouchStart={() => (engagedUntil.current = Date.now() + 10_000)}
    >
      <WebView
        ref={webview}
        source={{ uri }}
        style={{ flex: 1, backgroundColor: "transparent" }}
        originWhitelist={["https://*", "http://*"]}
        scrollEnabled={fill}
        setSupportMultipleWindows={false}
        allowsLinkPreview={false}
        onMessage={(event: WebViewMessageEvent) => {
          try {
            bridge.current?.handle(JSON.parse(event.nativeEvent.data));
          } catch {
            // Not ours.
          }
        }}
        // The page stays where it is; anything it tries to open goes to the browser instead.
        onShouldStartLoadWithRequest={(request) => {
          if (request.url === uri || request.url.startsWith("about:")) return true;
          if (/^(https?:|mailto:)/i.test(request.url)) void Linking.openURL(request.url);
          return false;
        }}
      />
    </View>
  );
}

/** A neutral tint while drawing; the finished page brings the mate's own. */
const DRAFT_ACCENT = { light: "#007aff", dark: "#0a84ff" };

/**
 * A live page drawing itself as the mate writes it: its draft so far, asked for every 700ms, in the
 * same kit and theme as the finished page, with scripts off so nothing in it runs. The card turns
 * into the working page once it's saved.
 */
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
      <View style={{ height: 380, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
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

export function AppPageCard({ state }: { state: WorkflowCard }) {
  const { colors } = useTheme();
  const page = state.page;
  const view = useAppView(page?.pageId || undefined).data;
  const actions = usePageActions(page?.pageId);
  const [full, setFull] = useState(false);
  if (!page) return null;
  if (page.status === "writing" && page.draftId) return <DraftView draftId={page.draftId} title={page.title} />;
  if (page.status === "failed" || !page.pageId)
    return <Text style={{ fontFamily: "DMSans_500Medium", fontSize: 14, color: colors.textMuted }}>{page.error ?? "The page couldn’t be made."}</Text>;
  return (
    <View style={{ gap: 6, opacity: page.status === "editing" ? 0.6 : 1 }}>
      {view ? (
        <AppPageView key={view.version} view={view} />
      ) : (
        <View style={{ height: page.height ?? 160, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
          <ActivityIndicator color={colors.textMuted} />
        </View>
      )}
      {view && (
        <View style={{ flexDirection: "row", gap: 18 }}>
          <Pressable accessibilityRole="button" onPress={() => setFull(true)} hitSlop={8} style={{ paddingVertical: 4 }}>
            <Text style={{ fontFamily: "DMSans_500Medium", fontSize: 13, color: colors.textMuted }}>Open full screen</Text>
          </Pressable>
          {/* The same share as a block page: personal details on it are confirmed first. */}
          <Pressable accessibilityRole="button" onPress={() => void actions.share(page.title)} hitSlop={8} style={{ paddingVertical: 4 }}>
            <Text style={{ fontFamily: "DMSans_500Medium", fontSize: 13, color: colors.textMuted }}>Share</Text>
          </Pressable>
        </View>
      )}
      {full && view && (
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
      )}
    </View>
  );
}
