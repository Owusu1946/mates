import { useAui, useAuiState } from "@assistant-ui/react-native";
import type { WorkflowCard } from "@expojet/api-contract";
import * as Linking from "expo-linking";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppLogo } from "../connections/app-connection";
import { useTheme } from "../theme/provider";
import { ChatIcon } from "./chat-icon";
import { isEmailResult } from "./email-preview";
import { EmailResults } from "./email-results";
import { ProductResult } from "./product-result";
import { CardButton } from "./card-button";
import { appResultSubtitle } from "./app-result-format";
import { MateAvatar } from "../mates/mate-avatar";
import { useMates } from "../mates/data";
import { LookupScopeDetails } from "./lookup-scope-details";
import { isAuditDetail, lookupEmptyState, lookupWarning, shouldShowLookupScope } from "./lookup-scope-format";
import { useChatColors } from "./chat-colors";
import { appResultVisibility } from "./app-result-visibility";

export function AppResponseCard({ state }: { state: WorkflowCard }) {
  const { isDark } = useTheme();
  const colors = useChatColors();
  const mates = useMates();
  const aui = useAui();
  const threadRunning = useAuiState((s) => s.thread.isRunning);
  const message = useAuiState((s) => s.message);
  const hasAnswer = message.content.some((part) => part.type === "text" && part.text.trim().length > 0);
  const visibility = appResultVisibility({ kind: state.kind, message, hasAnswer, threadRunning });
  const [choice, setChoice] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const submitted = useRef(false);
  useEffect(() => {
    if (!choice || threadRunning || submitted.current || !state.resumeRunId) return;
    submitted.current = true;
    aui.message.reload({
      runConfig: { custom: { resumeRunId: state.resumeRunId, choice } },
    });
  }, [choice, threadRunning, state.resumeRunId, aui]);
  const items = state.items?.filter(item => !/^(string|null|undefined)$/i.test(item.title.trim())) ?? [];
  const emails = isEmailResult(state.toolkit, items);
  const correctedEmailLabel = emails && state.toolkit !== "gmail";
  const empty = lookupEmptyState(state.lookupScopes);
  const showScope = shouldShowLookupScope(state.lookupScopes, items.length);
  const warning = lookupWarning(state.lookupScopes, items.length);
  const showFollowUps = visibility.showFollowUps && !!state.followUps?.length;
  const foreground = isDark ? "#fafafa" : "#18181b";
  const muted = isDark ? "#a1a1aa" : "#71717a";
  const border = isDark ? "#353538" : "#e9e9ec";
  const text = {
    fontFamily: "DMSans_400Regular",
    fontSize: 14,
    lineHeight: 20,
    color: muted,
  };
  // Answer first: wait for prose before surfacing result chrome mid-stream.
  if (!visibility.showResults) return null;
  return (
    <View style={{ width: "100%", gap: 12, marginVertical: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        {state.name && (
          <AppLogo name={correctedEmailLabel ? "Gmail" : state.name} logo={correctedEmailLabel ? undefined : state.logo} size={28} />
        )}
        <Text
          style={{
            flex: 1,
            fontFamily: "DMSans_600SemiBold",
            fontSize: 17,
            color: foreground,
          }}
        >
          {correctedEmailLabel ? "Emails" : state.label}
        </Text>
      </View>
      {!!state.detail && !isAuditDetail(state.detail) && <Text style={text}>{state.detail}</Text>}
      {!!warning && <Text style={text}>{warning}</Text>}
      {showScope && !!state.lookupScopes?.length && <LookupScopeDetails scopes={state.lookupScopes} />}
      {state.kind === "choice" ? (
        state.options?.map((option) => (
          <Pressable
            key={option.id}
            accessibilityRole="button"
            accessibilityLabel={`Use ${option.label}`}
            disabled={threadRunning || !!choice}
            onPress={() => setChoice(option.id)}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              padding: 16,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: border,
              backgroundColor: pressed
                ? isDark
                  ? "#303034"
                  : "#f4f4f5"
                : isDark
                  ? "#232326"
                  : "#fafafa",
              opacity: choice && choice !== option.id ? 0.5 : 1,
            })}
          >
            <AppLogo name={option.toolkit} logo={option.logo} size={36} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text
                style={{
                  fontFamily: "DMSans_600SemiBold",
                  fontSize: 15,
                  color: foreground,
                }}
              >
                {option.label}
              </Text>
              <Text style={text}>
                {choice === option.id
                  ? "Continuing your request…"
                  : option.detail}
              </Text>
            </View>
            <ChatIcon
              name={choice === option.id ? "check" : "next"}
              size={18}
              color={muted}
            />
          </Pressable>
        ))
      ) : (
        <>
          {!items.length && (
            <View
              style={{
                padding: 18,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: border,
                gap: 5,
              }}
            >
              <Text
                style={{
                  fontFamily: "DMSans_600SemiBold",
                  fontSize: 15,
                  color: foreground,
                }}
              >
                {empty.title}
              </Text>
              <Text style={text}>
                {empty.detail}
              </Text>
            </View>
          )}
          {emails ? <EmailResults items={items} /> : items.map((item, index) => (
            item.product ? <ProductResult key={`${item.sourceId}_${index}`} item={item} isDark={isDark} onOpen={() => {
              if (item.url?.startsWith("https://")) void Linking.openURL(item.url).catch(() => setLinkError("Couldn’t open the listing. Please try again."));
            }} /> :
            <View
              key={`${item.sourceId}_${index}`}
              style={{
                paddingVertical: 12,
                borderBottomWidth: index === items.length - 1 ? 0 : 1,
                borderColor: isDark ? "#353538" : "#e9e9ec",
                gap: 5,
              }}
            >
              {!!item.subtitle && (
                <Text style={{ ...text, fontSize: 12 }}>{appResultSubtitle(item.subtitle)}</Text>
              )}
              <Text
                selectable
                style={{
                  fontFamily: "DMSans_600SemiBold",
                  fontSize: 15,
                  lineHeight: 21,
                  color: foreground,
                }}
              >
                {item.title}
              </Text>
              {!!item.preview && (
                <Text selectable numberOfLines={3} style={{ ...text, color: muted }}>
                  {item.preview}
                </Text>
              )}
              {!!item.metrics?.length && (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 3 }}>
                  {item.metrics.map((metric, metricIndex) => {
                    const mate = mates.data?.mates.find((candidate) => candidate.name.trim().toLowerCase() === metric.trim().toLowerCase());
                    return (
                      <View
                        key={`${metric}-${metricIndex}`}
                        accessibilityRole={mate ? "image" : undefined}
                        accessibilityLabel={mate ? metric : undefined}
                        style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: mate ? 0 : undefined, backgroundColor: isDark ? "#29292d" : "#f1f1f3", borderRadius: 10, paddingHorizontal: mate ? 5 : 8, paddingVertical: 3 }}
                      >
                        {mate ? (
                          <MateAvatar gradient={mate.gradient} shape={mate.shape} size={14} still />
                        ) : (
                          <Text style={{ fontFamily: "DMSans_500Medium", fontSize: 11, lineHeight: 16, color: muted }}>{metric}</Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
              {item.url && (
                <View style={{ marginLeft: -8, marginTop: 1 }}>
                  <CardButton
                    variant="text"
                    label={
                      emails
                        ? "Open email"
                        : ["twitter", "x"].includes(state.toolkit ?? "")
                          ? "View post"
                          : state.toolkit === "web" ? "View source" : "Open in app"
                    }
                    onPress={() => {
                      if (item.url?.startsWith("https://"))
                        void Linking.openURL(item.url).catch(() =>
                          setLinkError(
                            "Couldn’t open the link. Please try again.",
                          ),
                        );
                    }}
                  />
                </View>
              )}
            </View>
          ))}
          {linkError && (
            <Text style={{ ...text, color: isDark ? "#fda4af" : "#be123c" }}>
              {linkError}
            </Text>
          )}
          {showFollowUps && (
            <View style={{ gap: 10, marginTop: 4 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {state.followUps!.map((action) => (
                  <Pressable
                    key={action.label}
                    accessibilityRole="button"
                    accessibilityLabel={action.label}
                    onPress={() => aui.thread.composer().setText(action.prompt)}
                    style={({ pressed }) => ({
                      paddingHorizontal: 14,
                      paddingVertical: 11,
                      borderRadius: 20,
                      borderCurve: "continuous",
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: colors.border,
                      backgroundColor: pressed ? colors.muted : colors.composer,
                    })}
                  >
                    <Text
                      style={{
                        fontFamily: "DMSans_500Medium",
                        fontSize: 14,
                        color: foreground,
                      }}
                    >
                      {action.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );
}
