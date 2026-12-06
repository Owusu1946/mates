import { useAuth } from "@clerk/expo";
import { useAui, useAuiState } from "@assistant-ui/react-native";
import type { WorkflowCard } from "@expojet/api-contract";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, Text, View } from "react-native";
import Animated, { FadeIn, useAnimatedStyle, useReducedMotion, withTiming } from "react-native-reanimated";
import { AppLogo } from "../connections/app-connection";
import { haptic } from "../haptics";
import { useTheme } from "../theme/provider";
import { runRequest } from "./background-chat";
import { ChatIcon } from "./chat-icon";
import { doneHeadline, planRows, receiptControls, receiptStatus, type Action, type Row } from "./plan-rows";
import { ShimmerText } from "./shimmer-text";

const GREEN = "#30A46C";
type Undone = Record<string, "busy" | "done" | "failed">;

/**
 * What a mate is about to do (one approval for the whole plan) or has done, without a box: a
 * summary line, then one compact row per action with its app's logo and quiet Open and Undo links.
 * Repeated finished actions fold into one row. Unticked actions are skipped; the server runs the
 * stored plan, so only the chosen ids travel back, never the actions themselves.
 */
export function PlanCard({ state }: { state: WorkflowCard }) {
  const aui = useAui();
  const running = useAuiState((s) => s.thread.isRunning);
  const { colors } = useTheme();
  const { getToken } = useAuth();
  const plan = state.plan;
  const [selected, setSelected] = useState(() => new Set(plan?.actions.map((a) => a.id)));
  const [answered, setAnswered] = useState<"approved" | "declined" | null>(null);
  const [undone, setUndone] = useState<Undone>({});
  const [open, setOpen] = useState(true);
  const undoClaims = useRef(new Set<string>());
  const reducedMotion = useReducedMotion();
  const zone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  if (!plan) return null;

  const reviewing = state.phase === "waiting" && !answered;
  const working = state.phase === "running" || (answered === "approved" && state.phase === "waiting");
  const finished = state.phase === "done" || state.phase === "error";
  const declined = state.label === "Plan declined" || answered === "declined";
  const rows = planRows(plan.actions, { group: finished && !declined, zone });

  const undo = async (action: Action) => {
    if (!action.undo || !receiptControls(action).undoable || undoClaims.current.has(action.id)) return;
    undoClaims.current.add(action.id);
    setUndone((current) => ({ ...current, [action.id]: "busy" }));
    try {
      await runRequest(getToken, action.undo.kind === "reminder" ? `reminders/${action.undo.id}/cancel` : `undo/${action.undo.id}`, {});
      setUndone((current) => ({ ...current, [action.id]: "done" }));
    } catch {
      setUndone((current) => ({ ...current, [action.id]: "failed" }));
    }
  };
  const answer = (choice: string, outcome: "approved" | "declined") => {
    haptic.light();
    setAnswered(outcome);
    aui.message.reload({ runConfig: { custom: { resumeRunId: state.resumeRunId, choice } } });
  };
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const headline = declined ? "Plan declined" : working ? "Working on it…" : finished ? doneHeadline(plan.actions) : state.label;
  const failedSome = finished && plan.actions.some((a) => ["Failed", "Not confirmed"].includes(receiptStatus(a)));
  const lineStyle = { fontFamily: "DMSans_500Medium", fontSize: 14.5, letterSpacing: 0.1 } as const;

  return (
    <Animated.View style={{ marginVertical: 4, gap: 8 }}>
      {/* The summary line: what's proposed, happening, or done. Finished, it folds the rows away. */}
      <Pressable
        accessibilityRole={finished ? "button" : "header"}
        accessibilityState={finished ? { expanded: open } : undefined}
        disabled={!finished}
        onPress={() => {
          haptic.selection();
          setOpen((value) => !value);
        }}
        hitSlop={6}
        style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7, alignSelf: "flex-start", opacity: pressed ? 0.6 : 1 })}
      >
        {finished && !declined && (failedSome || plan.actions.some(a => receiptStatus(a) === "Completed")) && <ChatIcon name={failedSome ? "close" : "check"} color={failedSome ? colors.error : GREEN} size={16} />}
        {working ? (
          <ShimmerText text={headline} active style={lineStyle} />
        ) : (
          <Text style={[lineStyle, { color: declined ? colors.textMuted : reviewing ? colors.textMuted : colors.text, fontSize: reviewing ? 13 : 14.5 }]}>{headline}</Text>
        )}
        {finished && !declined && <Chevron open={open} />}
      </Pressable>
      {reviewing && !!plan.summary && <Text style={{ color: colors.text, fontFamily: "DMSans_500Medium", fontSize: 15.5, lineHeight: 22 }}>{plan.summary}</Text>}

      {(open || !finished) && !declined && (
        <Animated.View entering={reducedMotion ? undefined : FadeIn.duration(160)} style={{ gap: 12 }}>
          {rows.map((row) => (
            <ActionRow key={row.key} row={row} reviewing={reviewing} selected={selected} onToggle={toggle} undone={undone} onUndo={undo} zone={zone} />
          ))}
        </Animated.View>
      )}

      {reviewing && (
        <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
          <Pill label={selected.size === plan.actions.length ? "Approve" : `Approve ${selected.size}`} strong disabled={running || selected.size === 0} onPress={() => answer(`approve:${[...selected].join(",")}`, "approved")} />
          <Pill label="Not now" disabled={running} onPress={() => answer("decline", "declined")} />
        </View>
      )}
      {declined && <Text style={{ color: colors.textMuted, fontFamily: "DMSans_400Regular", fontSize: 13.5 }}>Nothing was changed.</Text>}
    </Animated.View>
  );
}

/** Existing receipt rows retain their grouping; each completed action exposes its own supported controls. */
export function ActionRow({ row, reviewing, selected, onToggle, undone, onUndo, zone }: { row: Row; reviewing: boolean; selected: Set<string>; onToggle: (id: string) => void; undone: Undone; onUndo: (action: Action) => void; zone: string }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [now, setNow] = useState(Date.now);
  const opening = useRef(false);
  const reducedMotion = useReducedMotion();
  const first = row.actions[0]!;
  const group = row.actions.length > 1;
  const checked = selected.has(first.id);
  const allUndone = row.actions.every(action => undone[action.id] === "done");
  const busy = undone[first.id] === "busy";
  const failedUndo = undone[first.id] === "failed";
  const controls = receiptControls(first, now);
  const status = receiptStatus(first);
  useEffect(() => {
    const deadlines = row.actions.flatMap(action => action.undo?.expiresAt ? [Date.parse(action.undo.expiresAt)] : []).filter(time => Number.isFinite(time) && time > now);
    if (!deadlines.length) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(2_147_000_000, Math.max(1, Math.min(...deadlines) - Date.now() + 1)));
    return () => clearTimeout(timer);
  }, [row.actions, now]);
  const openLink = async (url: string) => {
    if (opening.current) return;
    opening.current = true;
    setLinkError("");
    try { await Linking.openURL(url); }
    catch { setLinkError("Couldn’t open this link. Try again or open the app directly."); }
    finally { opening.current = false; }
  };
  const body = (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, opacity: reviewing && !checked || first.status === "skipped" ? 0.5 : 1 }}>
      {reviewing ? <View style={{ width: 20, height: 20, marginTop: 1, borderRadius: 6, borderWidth: 1.5, borderColor: checked ? colors.text : colors.border, backgroundColor: checked ? colors.text : "transparent", alignItems: "center", justifyContent: "center" }}>{checked ? <ChatIcon name="check" color={colors.background} size={13} /> : null}</View> : null}
      <View style={{ width: 20, alignItems: "center", marginTop: 1 }}>{first.kind === "app" && first.app ? <AppLogo name={first.app} logo={first.logo} size={20} /> : <ChatIcon name="tasks" color={colors.textSecondary} size={18} />}</View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text numberOfLines={2} style={{ color: colors.text, fontFamily: "DMSans_500Medium", fontSize: 14.5, lineHeight: 20, textDecorationLine: allUndone ? "line-through" : "none" }}>{row.primary}</Text>
        {["Failed", "Not confirmed"].includes(status) ? <Text style={{ color: colors.error, fontFamily: "DMSans_400Regular", fontSize: 13, lineHeight: 19 }}>{first.error ?? "The action was not confirmed. Check the app before trying again."}</Text> : row.secondary ? <Text numberOfLines={2} style={{ color: colors.textMuted, fontFamily: "DMSans_400Regular", fontSize: 13, lineHeight: 19 }}>{row.secondary}</Text> : null}
      </View>
      {first.status === "running" ? <ActivityIndicator size="small" color={colors.textMuted} /> : first.status === "skipped" ? <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>Skipped</Text> : group ? <Chevron open={open} /> : null}
    </View>
  );
  return (
    <View testID="action-receipt-row" style={{ gap: 6 }}>
      {reviewing ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={row.primary} onPress={() => onToggle(first.id)} style={{ minHeight: 44 }}>{body}</Pressable>
        : group ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${row.primary}. ${open ? "Hide" : "Show"} each`} onPress={() => setOpen(value => !value)} style={{ minHeight: 44 }}>{body}</Pressable> : body}
      {!group ? <View style={{ marginLeft: reviewing ? 60 : 30, gap: 6 }}>
        {!reviewing && first.details.length > 0 ? <TextLink label={detailsOpen ? "Hide details" : "Show details"} expanded={detailsOpen} onPress={() => setDetailsOpen(value => !value)} /> : null}
        {detailsOpen ? <View style={{ gap: 5 }}>{first.details.map((detail, index) => <Text selectable key={`${detail.label}_${index}`} style={{ color: colors.textSecondary, fontFamily: "DMSans_400Regular", fontSize: 13, lineHeight: 20 }}><Text style={{ fontFamily: "DMSans_500Medium" }}>{detail.label}: </Text>{detail.value}</Text>)}</View> : null}
        {!reviewing && status === "Completed" && detailsOpen && first.completedAt && Number.isFinite(Date.parse(first.completedAt)) ? <Text style={{ color: colors.textMuted, fontSize: 12.5 }}>Confirmed: {new Date(first.completedAt).toLocaleString()}</Text> : null}
        {!reviewing && !allUndone ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {controls.links.map(link => <TextLink key={link.url} label={link.label || "Open"} onPress={() => void openLink(link.url)} />)}
          {controls.undoable && !failedUndo ? <TextLink label={busy ? "Undoing…" : "Undo"} disabled={busy} onPress={() => onUndo(first)} /> : null}
        </View> : null}
        {allUndone ? <Text style={{ color: colors.textSecondary, fontSize: 13 }}>Undone</Text> : null}
        {failedUndo ? <Text style={{ color: colors.error, fontSize: 13, lineHeight: 19 }}>Undo was not confirmed. Check the app directly before making another change.</Text> : null}
        {linkError ? <Text accessibilityRole="alert" style={{ color: colors.error, fontSize: 13 }}>{linkError}</Text> : null}
      </View> : null}
      {group && open ? <Animated.View entering={reducedMotion ? undefined : FadeIn.duration(160)} style={{ marginLeft: 9.5, paddingLeft: 20.5, borderLeftWidth: 1, borderColor: colors.border, gap: 14 }}>{row.actions.map(action => <ActionRow key={action.id} row={planRows([action], { group: false, zone })[0]!} reviewing={false} selected={selected} onToggle={onToggle} undone={undone} onUndo={onUndo} zone={zone} />)}</Animated.View> : null}
    </View>
  );
}

function TextLink({ label, disabled, expanded, onPress }: { label: string; disabled?: boolean; expanded?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, ...(expanded !== undefined ? { expanded } : {}) }} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 8, marginLeft: -8, justifyContent: "center", alignSelf: "flex-start", opacity: disabled ? 0.4 : pressed ? 0.5 : 1 })}><Text style={{ color: colors.textSecondary, fontFamily: "DMSans_600SemiBold", fontSize: 13 }}>{label}</Text></Pressable>;
}

export function Pill({ label, strong, disabled, onPress }: { label: string; strong?: boolean; disabled?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ height: 34, paddingHorizontal: 16, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: strong ? colors.text : "transparent", borderWidth: strong ? 0 : 1, borderColor: colors.border, opacity: disabled ? 0.4 : pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}
    >
      <Text style={{ color: strong ? colors.background : colors.text, fontFamily: "DMSans_600SemiBold", fontSize: 13.5 }}>{label}</Text>
    </Pressable>
  );
}

/** Points right when folded, down when open. */
function Chevron({ open }: { open: boolean }) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: withTiming(open ? "0deg" : "-90deg", { duration: reducedMotion ? 0 : 180 }) }] }));
  return (
    <Animated.View style={style}>
      <ChatIcon name="chevronDown" color={colors.textMuted} size={15} />
    </Animated.View>
  );
}
