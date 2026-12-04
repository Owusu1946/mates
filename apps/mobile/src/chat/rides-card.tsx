import { useAui, useAuiState } from "@assistant-ui/react-native";
import type { WorkflowCard } from "@expojet/api-contract";
import { useEffect, useRef, useState } from "react";
import { Alert, AppState, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/provider";
import { CardButton } from "./card-button";
import { quoteCheckedAt, ridePresentation } from "./ride-presentation";

function price(value: { amount: number; currency: string }) {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency: value.currency }).format(value.amount); }
  catch { return `${value.currency} ${value.amount}`; }
}

function providerLabel(value: string) {
  const known = { uber: "Uber", bolt: "Bolt", yango: "Yango" } as const;
  return known[value.toLowerCase() as keyof typeof known] ?? value;
}

export function RidesCard({ state }: { state: WorkflowCard }) {
  const data = state.rides;
  const { colors } = useTheme();
  const aui = useAui();
  const draft = useAuiState((value) => value.composer.text);
  const running = useAuiState((value) => value.thread.isRunning);
  const [expandedRoute, setExpandedRoute] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [refreshState, setRefreshState] = useState<"idle" | "added" | "sent">("idle");
  const refreshInFlight = useRef(false);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;

  useEffect(() => {
    setNow(Date.now());
    const remaining = Date.parse(data?.fetchedAt ?? "") + 10 * 60_000 - Date.now();
    const timer = Number.isFinite(remaining) && remaining > 0 ? setTimeout(() => setNow(Date.now()), remaining) : undefined;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") setNow(Date.now());
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [data?.fetchedAt]);

  useEffect(() => {
    if (refreshState === "sent" && !running) {
      refreshInFlight.current = false;
      setRefreshState("idle");
    }
  }, [refreshState, running]);

  if (!data) return null;

  const view = ridePresentation(data);
  const fetchedAt = Date.parse(data.fetchedAt);
  const stale = !Number.isFinite(fetchedAt) || now - fetchedAt >= 10 * 60_000;
  const refreshPrompt = `Check ${view.delivery ? "package delivery quotes" : data.mode === "transit" ? "public transport" : data.mode === "rides" ? "ride prices" : "rides and public transport"} from ${data.from} to ${data.to} in ${data.country === "gh" ? "Ghana" : "Great Britain"} again.`;

  const refresh = () => {
    if (refreshInFlight.current || running) return;
    const composer = aui.thread.composer();
    const current = latestDraft.current.trim();
    if (current) {
      if (!current.includes(refreshPrompt)) composer.setText(`${current}\n${refreshPrompt}`);
      setRefreshState("added");
      return;
    }
    refreshInFlight.current = true;
    try {
      composer.setText(refreshPrompt);
      composer.send();
      setRefreshState("sent");
    } catch {
      refreshInFlight.current = false;
      Alert.alert("Couldn't check again", "Your request is in the message box. Try sending it again.");
    }
  };

  const openRide = async (handoff: NonNullable<NonNullable<typeof data>["handoffs"]>[number]) => {
    if (!handoff) return;
    try {
      await Linking.openURL(handoff.url);
    } catch {
      if (handoff.fallbackUrl) {
        try { await Linking.openURL(handoff.fallbackUrl); return; } catch { /* show the same error below */ }
      }
      Alert.alert("Could not open ride provider", "Please try again later.");
    }
  };

  const transitLabel = data.transitNetwork === "trotro" ? "Trotro" : data.transitNetwork === "bus" ? "Bus" : "Public transport";
  return (
    <View testID="rides-result-card" style={{ gap: 18, marginVertical: 8, padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 20, borderCurve: "continuous", backgroundColor: colors.card }}>
      <View style={{ gap: 10 }}>
        <Text accessibilityRole="header" style={{ color: colors.textSecondary, fontFamily: "DMSans_600SemiBold", fontSize: 14 }}>{view.title}</Text>
        <View style={{ gap: 6 }}>
          <Text selectable style={{ color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 14, lineHeight: 21 }}>From · {data.from}</Text>
          <Text selectable style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 16, lineHeight: 23 }}>To · {data.to}</Text>
        </View>
      </View>

      {view.noResults ? (
        <Text selectable accessibilityLiveRegion="polite" style={{ color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 15, lineHeight: 23 }}>{view.emptyMessage}</Text>
      ) : (
        <>
          {view.rides.length > 0 ? (
            <View style={{ gap: 14 }}>
              {view.rides.map(({ option, handoff }, index) => (
                <View key={`${option.provider}-${option.name}-${index}`} style={{ gap: 7, paddingTop: index ? 14 : 0, borderTopWidth: index ? StyleSheet.hairlineWidth : 0, borderTopColor: colors.border }}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", columnGap: 14, rowGap: 6 }}>
                    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 130, gap: 3 }}>
                      <Text selectable style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 16, lineHeight: 23 }}>{providerLabel(option.provider)}</Text>
                      <Text selectable style={{ color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 14, lineHeight: 21 }}>{option.name}</Text>
                      {option.etaMinutes !== undefined ? <Text selectable style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 20 }}>Pickup in about {option.etaMinutes} min</Text> : null}
                      {option.availability === "unknown" ? <Text selectable style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 20 }}>Availability not confirmed</Text> : null}
                    </View>
                    <Text selectable style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 20, lineHeight: 28, fontVariant: ["tabular-nums"] }}>{price(option.price!)}</Text>
                  </View>
                  {handoff ? <CardButton variant="text" label={`Open ${providerLabel(option.provider)}`} onPress={() => { void openRide(handoff); }} /> : null}
                  {handoff && !handoff.prefilled ? <Text selectable style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 20 }}>Enter pickup and destination in the provider's app.</Text> : null}
                </View>
              ))}
            </View>
          ) : null}

          {view.routes.length > 0 ? (
            <View style={{ gap: 14 }}>
              {data.mode !== "transit" ? <Text accessibilityRole="header" style={{ color: colors.textSecondary, fontFamily: "DMSans_600SemiBold", fontSize: 14 }}>{transitLabel}</Text> : null}
              {view.routes.map((route, index) => {
                const open = expandedRoute === index;
                const duration = route.minutes ? route.minutes.min === route.minutes.max ? `${route.minutes.min} min` : `${route.minutes.min}–${route.minutes.max} min` : null;
                const firstStep = route.steps[0]?.instruction ?? route.steps[0]?.route;
                return (
                  <View key={`route-${index}`} style={{ gap: 8, paddingTop: index ? 14 : 0, borderTopWidth: index ? StyleSheet.hairlineWidth : 0, borderTopColor: colors.border }}>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 14, rowGap: 6 }}>
                      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 130, gap: 4 }}>
                        <Text selectable style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 16, lineHeight: 23 }}>{view.routes.length > 1 ? `Route ${index + 1}` : transitLabel}</Text>
                        {duration ? <Text selectable style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>{duration}</Text> : null}
                        {firstStep ? <Text selectable style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>{firstStep}</Text> : null}
                      </View>
                      <Text selectable style={{ color: colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 20, lineHeight: 28, fontVariant: ["tabular-nums"] }}>{price({ amount: route.fare, currency: route.currency })}</Text>
                    </View>
                    {route.steps.length > 0 ? (
                      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${open ? "Hide" : "View"} route ${index + 1} steps`} onPress={() => setExpandedRoute(open ? null : index)} style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", alignSelf: "flex-start", opacity: pressed ? 0.6 : 1 })}>
                        <Text style={{ color: colors.text, fontFamily: "DMSans_500Medium", fontSize: 14 }}>{open ? "Hide steps" : "View steps"}</Text>
                      </Pressable>
                    ) : null}
                    {open ? <View style={{ gap: 10, paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: colors.border }}>
                      {route.steps.map((step, stepIndex) => (
                        <Text selectable key={`step-${stepIndex}`} style={{ color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 14, lineHeight: 22 }}>{stepIndex + 1}. {step.instruction ?? step.route}{step.stopCount !== undefined ? ` · ${step.stopCount} stops` : ""}</Text>
                      ))}
                    </View> : null}
                  </View>
                );
              })}
            </View>
          ) : null}
          {view.notices.length > 0 ? <Text selectable style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 20 }}>{view.notices.join(" ")}</Text> : null}
        </>
      )}

      <View style={{ gap: 8, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
        <Text selectable style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 19 }}>Via {data.provider} · {quoteCheckedAt(data.fetchedAt)}{"\n"}{stale ? "Prices may have changed. Check again before proceeding." : "Estimates may change before you confirm."}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginLeft: -8 }}>
          <CardButton variant="text" disabled={running || refreshState === "sent"} label={refreshState === "sent" ? "Checking again…" : view.failed || view.partial ? "Try again" : "Check again"} onPress={refresh} />
          {refreshState === "added" && draft.includes(refreshPrompt) ? <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary, fontSize: 13 }}>Added to your message for review.</Text> : null}
        </View>
      </View>
    </View>
  );
}
