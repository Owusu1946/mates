import { useAuth } from "@clerk/expo";
import { CardButton } from "../chat/card-button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, Image, Text, View } from "react-native";
import { SVG } from "@mhaadi/svg/react-native";
import Calendar01Icon from "@hugeicons/core-free-icons/Calendar01Icon";
import GithubIcon from "@hugeicons/core-free-icons/GithubIcon";
import GoogleDocIcon from "@hugeicons/core-free-icons/GoogleDocIcon";
import GoogleDriveIcon from "@hugeicons/core-free-icons/GoogleDriveIcon";
import GoogleSheetIcon from "@hugeicons/core-free-icons/GoogleSheetIcon";
import Mail01Icon from "@hugeicons/core-free-icons/Mail01Icon";
import Notion01Icon from "@hugeicons/core-free-icons/Notion01Icon";
import SlackIcon from "@hugeicons/core-free-icons/SlackIcon";
import { HugeiconsIcon } from "@/components/ui/hugeicon";
import { createApiClient } from "../data/api";
import { useTheme } from "../theme/provider";
import type { AppConnection } from "@expojet/api-contract";
import { useToast } from "../components/toast";

WebBrowser.maybeCompleteAuthSession();

function fallbackAppMark(name: string, isDark: boolean) {
  const app = name.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (["gmail", "googlemail", "email"].includes(app)) return { icon: Mail01Icon, color: "#EA4335" };
  if (["calendar", "googlecalendar"].includes(app)) return { icon: Calendar01Icon, color: "#4285F4" };
  if (["drive", "googledrive"].includes(app)) return { icon: GoogleDriveIcon, color: "#34A853" };
  if (["docs", "googledocs"].includes(app)) return { icon: GoogleDocIcon, color: "#4285F4" };
  if (["sheets", "googlesheets"].includes(app)) return { icon: GoogleSheetIcon, color: "#34A853" };
  if (app === "slack") return { icon: SlackIcon, color: "#611f69" };
  if (app === "github") return { icon: GithubIcon, color: isDark ? "#fafafa" : "#24292f" };
  if (app === "notion") return { icon: Notion01Icon, color: isDark ? "#fafafa" : "#18181b" };
  return null;
}

export function AppLogo({
  name,
  logo,
  size = 42 }: {
  name: string;
  logo?: string;
  size?: number }) {
  const [failed, setFailed] = useState(false);
  const [svgFailed, setSvgFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    setSvgFailed(false);
  }, [logo]);
  const { isDark } = useTheme();
  const fallback = fallbackAppMark(name, isDark);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.27,
        backgroundColor: isDark ? "#27272a" : "#f4f4f5",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {logo &&
      !svgFailed &&
      !failed &&
      /logos\.composio\.dev|\.svg(?:\?|$)/i.test(logo) ? (
        <SVG
          src={logo}
          width={size * 0.68}
          height={size * 0.68}
          onSvgError={() => setSvgFailed(true)}
        />
      ) : logo && !failed ? (
        <Image
          source={{ uri: logo }}
          onError={() => setFailed(true)}
          style={{ width: size * 0.68, height: size * 0.68 }}
          resizeMode="contain"
        />
      ) : fallback ? (
        <HugeiconsIcon icon={fallback.icon} size={size * 0.56} color={fallback.color} />
      ) : (
        <Text
          style={{
            fontFamily: "DMSans_600SemiBold",
            fontSize: size * 0.45,
            color: isDark ? "#fafafa" : "#18181b",
          }}
        >
          {name.charAt(0)}
        </Text>
      )}
    </View>
  );
}

export function ConnectionButton({
  app,
  onConnected,
  callbackPath = "/connections",
  label,
  disabled = false,
  compact = false,
}: {
  app: AppConnection;
  onConnected?: () => void;
  callbackPath?: string;
  label?: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { getToken, userId } = useAuth();
  const token = useRef(getToken);
  token.current = getToken;
  const api = useMemo(() => createApiClient(() => token.current()), []);
  const { isDark } = useTheme();
  const cache = useQueryClient();
  const { show } = useToast();
  const [opening, setOpening] = useState(false);
  const [pending, setPending] = useState(false);
  const resumed = useRef(false);
  const callback = useRef(onConnected);
  callback.current = onConnected;
  const status = useQuery({
    queryKey: ["app-connection", userId, app.slug],
    initialData: app,
    queryFn: async () => {
      const response = await api.v1.apps[":slug"].$get({
        param: { slug: app.slug },
      });
      const data = await response.json();
      if (!response.ok || !("app" in data))
        throw new Error("Couldn’t check this connection. Try again.");
      return data.app;
    },
    refetchInterval: pending ? 3500 : false,
    refetchIntervalInBackground: false,
  });
  const connected = status.data.connected || status.data.noAuth;
  useEffect(() => {
    if (!pending || !connected || resumed.current) return;
    resumed.current = true;
    setPending(false);
    void cache.invalidateQueries({ queryKey: ["connected-apps", userId] });
    show({ message: `${app.name} connected.`, tone: "success" });
    callback.current?.();
  }, [connected, pending, cache, userId, app.name, show]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && pending) void status.refetch();
    });
    return () => subscription.remove();
  }, [pending, status.refetch]);
  useEffect(() => {
    if (
      pending &&
      ["FAILED", "EXPIRED", "REVOKED", "DISABLED"].includes(status.data.status)
    ) {
      setPending(false);
      show({ message: `Couldn’t connect ${app.name}.`, tone: "error" });
    }
  }, [pending, status.data.status, app.name, show]);
  const connect = async () => {
    if (opening || disabled) return;
    if (connected && callback.current) {
      callback.current();
      return;
    }
    setOpening(true);
    resumed.current = false;
    try {
      const callbackUrl = Linking.createURL(callbackPath);
      const response = await api.v1.apps[":slug"].connect.$post(
        { param: { slug: app.slug } },
        {
          init: { body: JSON.stringify({ callbackUrl }) },
          headers: { "content-type": "application/json" },
        },
      );
      const data = await response.json();
      if (!response.ok || !("connected" in data))
        throw new Error("Couldn’t start the connection. Try again.");
      setPending(true);
      let cancelled = false;
      if (!data.connected) {
        if (
          !data.connectUrl ||
          !/^https:\/\/connect\.composio\.(dev|ai)\//.test(data.connectUrl)
        )
          throw new Error("A secure connection link was not returned.");
        const authorization = await WebBrowser.openAuthSessionAsync(
          data.connectUrl,
          callbackUrl);
        cancelled =
          authorization.type === "cancel" || authorization.type === "dismiss";
      }
      const refreshed = await status.refetch();
      if (cancelled && !refreshed.data?.connected && !refreshed.data?.noAuth) {
        setPending(false);
        // Dismissing the provider sheet is an intentional choice, not a failure.
      }
    } catch {
      show({ message: `Couldn’t connect ${app.name}.`, tone: "error" });
      setPending(false);
    } finally {
      setOpening(false);
    }
  };
  return (
    <View style={{ gap: 6, flexDirection: "column", alignItems: compact ? "flex-end" : "stretch" }}>
      <CardButton
        variant={compact ? "outlined" : "filled"}
        align={compact ? "end" : "start"}
        label={opening
              ? "Connecting…"
              : connected
                ? onConnected
                  ? "Continue task"
                  : "Connected"
                : pending
                  ? "Finish connecting"
                  : (label ?? `Connect ${app.name}`)}
        disabled={disabled || opening || (connected && !onConnected)}
        onPress={() => void connect()}
      />
      {status.error && (
        <Text
          accessibilityLiveRegion="polite"
          style={{
            fontSize: 11,
            lineHeight: 15,
            color: isDark ? "#fda4af" : "#be123c",
            ...(compact ? { width: 170, textAlign: "right" as const } : {}),
          }}
        >
          Can’t check connection. Try again.
        </Text>
      )}
      {pending && !opening && (
        <Text style={{ fontSize: 12, color: isDark ? "#a1a1aa" : "#71717a" }}>
          Waiting for authorization. Return here when you’re done.
        </Text>
      )}
    </View>
  );
}
