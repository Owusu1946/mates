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
import { appResultSubtitle } from "./app-result-format";
import { MateAvatar } from "../mates/mate-avatar";
import { useMates } from "../mates/data";
import { LookupScopeDetails } from "./lookup-scope-details";
import { isAuditDetail, lookupEmptyState, lookupWarning, shouldShowLookupScope } from "./lookup-scope-format";
import { useChatColors } from "./chat-colors";
import { appResultVisibility } from "./app-result-visibility";
import { FollowUpPills } from "./follow-up-pills";
import { MAX_PREVIEW_ITEMS } from "./response-limits";
import { ShowMoreLink } from "./show-more-link";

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
  const [listExpanded, setListExpanded] = useState(false);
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
  const previewItems = listExpanded ? items : items.slice(0, MAX_PREVIEW_ITEMS);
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
  const listTitle = correctedEmailLabel ? "Emails" : state.label;
  const showListHeader = !items.length;
  return (
    <View style={{ width: "100%", gap: items.length ? 6 : 12, marginVertical: items.length ? 4 : 10 }}>
      {showListHeader ? (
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
            {listTitle}
          </Text>
        </View>
      ) : state.name ? (
        <AppLogo name={correctedEmailLabel ? "Gmail" : state.name} logo={correctedEmailLabel ? undefined : state.logo} size={22} />
      ) : !!listTitle ? (
        <Text numberOfLines={1} style={{ fontFamily: "DMSans_500Medium", fontSize: 14, color: muted }}>
          {listTitle}
        </Text>
      ) : null}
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
          {emails ? (
            <EmailResults items={items} />
          ) : (
            <>
            {previewItems.map((item, index) =>
              item.product ? (
                <ProductResult
                  key={`${item.sourceId}_${index}`}
                  item={item}
                  isDark={isDark}
                  onOpen={() => {
                    if (item.url?.startsWith("https://"))
                      void Linking.openURL(item.url).catch(() => setLinkError("Couldn’t open the listing. Please try again."));
                  }}
                />
              ) : (
                <Pressable
                  key={`${item.sourceId}_${index}`}
                  accessibilityRole={item.url ? "link" : "text"}
                  accessibilityLabel={item.title}
                  disabled={!item.url}
                  onPress={() => {
                    if (item.url?.startsWith("https://"))
                      void Linking.openURL(item.url).catch(() => setLinkError("Couldn’t open the link. Please try again."));
                  }}
                  style={({ pressed }) => ({
                    paddingVertical: 11,
                    borderBottomWidth: index === previewItems.length - 1 && (listExpanded || items.length <= MAX_PREVIEW_ITEMS) ? 0 : StyleSheet.hairlineWidth,
                    borderColor: isDark ? "#353538" : "#e9e9ec",
                    gap: 4,
                    opacity: item.url && pressed ? 0.65 : 1,
                  })}
                >
                  {!!item.subtitle && (
                    <Text numberOfLines={1} style={{ ...text, fontSize: 12 }}>
                      {appResultSubtitle(item.subtitle)}
                    </Text>
                  )}
                  <Text
                    numberOfLines={2}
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
                    <Text selectable numberOfLines={2} style={{ ...text, color: muted }}>
                      {item.preview}
                    </Text>
                  )}
                  {!!item.metrics?.length && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
                      {item.metrics.map((metric, metricIndex) => {
                        const mate = mates.data?.mates.find(
                          (candidate) => candidate.name.trim().toLowerCase() === metric.trim().toLowerCase(),
                        );
                        return (
                          <View
                            key={`${metric}-${metricIndex}`}
                            accessibilityRole={mate ? "image" : undefined}
                            accessibilityLabel={mate ? metric : undefined}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: mate ? 0 : undefined,
                              backgroundColor: isDark ? "#29292d" : "#f1f1f3",
                              borderRadius: 10,
                              paddingHorizontal: mate ? 5 : 8,
                              paddingVertical: 3,
                            }}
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
                </Pressable>
              ),
            )}
            <ShowMoreLink total={items.length} expanded={listExpanded} onToggle={() => setListExpanded((open) => !open)} />
            </>
          )}
          {linkError && (
            <Text style={{ ...text, color: isDark ? "#fda4af" : "#be123c" }}>
              {linkError}
            </Text>
          )}
          {showFollowUps && <FollowUpPills actions={state.followUps!} />}
        </>
      )}
    </View>
  );
}
