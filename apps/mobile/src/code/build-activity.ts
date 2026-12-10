import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "@clerk/expo";
import { activityUrl, buildActivity, DEFAULT_ESTIMATE_MS, isActive, type BuildActivityProps, type CodeItem } from "@muse-clone/code-core/timeline";
import { useEffect } from "react";
import { Platform } from "react-native";
import { runRequest } from "../chat/background-chat";

type Factory = import("expo-widgets").LiveActivityFactory<BuildActivityProps>;
type Activity = import("expo-widgets").LiveActivity<BuildActivityProps>;

/**
 * A build's Live Activity, from the phone's side: started when the phone sees a run begin, its
 * push token handed to the API (which keeps it current while the phone is locked, apps/api
 * code-activity.ts), updated here while the app is open, and ended when the run does.
 */

let factory: Factory | null | undefined;
function getFactory() {
  if (Platform.OS !== "ios") return null;
  if (factory !== undefined) return factory;
  try {
    // Loading the module hands iOS the activity's layout, as the call's activity does.
    factory = (require("./build-live-activity") as { default: Factory }).default;
  } catch (error) {
    console.warn("[build-live-activity] Unavailable:", error instanceof Error ? error.message : String(error));
    factory = null;
  }
  return factory;
}

type Followed = { activity: Activity; estimateMs: number; startedAtMs: number; last: string };
const followed = new Map<string, Followed>();
/** Runs that had an activity: one you swiped away isn't started again. */
const STORE = "mates.build-activities";
type Stored = Record<string, { activityId: string; at: number }>;

async function readStore(): Promise<Stored> {
  try {
    return JSON.parse((await AsyncStorage.getItem(STORE)) ?? "{}") as Stored;
  } catch {
    return {};
  }
}
async function remember(runId: string, activityId: string) {
  const stored = await readStore();
  // Keep the last day's: an old run never comes back.
  const fresh = Object.fromEntries(Object.entries(stored).filter(([, value]) => Date.now() - value.at < 86_400_000));
  await AsyncStorage.setItem(STORE, JSON.stringify({ ...fresh, [runId]: { activityId, at: Date.now() } })).catch(() => undefined);
}

type Run = { runId: string; title: string; projectId: string | null; items: CodeItem[]; status: string };
const signature = (props: BuildActivityProps) => `${props.tone}|${props.text}`;

/** Starting one is async; updates that arrive meanwhile wait for the same start, never a second. */
const starting = new Map<string, Promise<Followed | null>>();

function activityFor(run: Run, getToken: () => Promise<string | null>): Promise<Followed | null> {
  const known = followed.get(run.runId);
  if (known) return Promise.resolve(known);
  const pending = starting.get(run.runId) ?? startOrAttach(run, getToken).finally(() => starting.delete(run.runId));
  starting.set(run.runId, pending);
  return pending;
}

/** The activity for this run: the one already showing (after the app restarted), or a new one. */
async function startOrAttach(run: Run, getToken: () => Promise<string | null>): Promise<Followed | null> {
  const make = getFactory();
  if (!make) return null;
  const stored = (await readStore())[run.runId];
  const existing = stored ? make.getInstances().find((instance) => instance.getId() === stored.activityId) : undefined;
  // It had one and it's gone (swiped away, or ended): leave it be.
  if (stored && !existing) return null;
  if (!existing && !isActive(run.status)) return null;

  const now = Date.now();
  const props = buildActivity({ ...run, startedAtMs: now, estimateMs: DEFAULT_ESTIMATE_MS, nowMs: now });
  let activity: Activity;
  try {
    activity = existing ?? make.start(props, activityUrl(run.runId, run.title, run.projectId, false));
  } catch (error) {
    // Live Activities turned off for Mates, or too many running: the chat line still has it all.
    console.warn("[build-live-activity] Couldn't start:", error instanceof Error ? error.message : String(error));
    return null;
  }
  const entry: Followed = { activity, estimateMs: DEFAULT_ESTIMATE_MS, startedAtMs: now, last: signature(props) };
  followed.set(run.runId, entry);
  void remember(run.runId, activity.getId());

  const register = async (token: string | null) => {
    if (!token) return;
    try {
      const answer = await runRequest<{ estimateMs: number; startedAt: string }>(getToken, `code-runs/${run.runId}/live-activity`, { activityId: activity.getId(), token });
      entry.estimateMs = answer.estimateMs;
      entry.startedAtMs = Date.parse(answer.startedAt) || entry.startedAtMs;
    } catch (error) {
      console.warn("[build-live-activity] Token not sent:", error instanceof Error ? error.message : String(error));
    }
  };
  // iOS hands the token over shortly after start, and may change it later.
  activity.addPushTokenListener((event) => void register(event.pushToken));
  void activity.getPushToken().then(register, () => undefined);
  return entry;
}

/** Draws the run as it is now, while the app is open; ends the activity when the run ends. */
async function follow(run: Run, getToken: () => Promise<string | null>) {
  const entry = await activityFor(run, getToken);
  if (!entry) return;
  const props = buildActivity({ ...run, startedAtMs: entry.startedAtMs, estimateMs: entry.estimateMs, nowMs: Date.now() });
  const next = signature(props);
  if (next === entry.last) return;
  entry.last = next;
  try {
    if (props.tone === "working" || props.tone === "waiting") await entry.activity.update(props);
    else {
      followed.delete(run.runId);
      await entry.activity.end("default", props);
    }
  } catch (error) {
    console.warn("[build-live-activity] Update failed:", error instanceof Error ? error.message : String(error));
  }
}

/** A run shown in the chat keeps its Live Activity in step while the app is open. */
export function useBuildActivity(run: Run & { loaded: boolean; enabled: boolean }) {
  const { getToken } = useAuth();
  const { runId, title, projectId, items, status, loaded, enabled } = run;
  useEffect(() => {
    if (!enabled || !loaded || Platform.OS !== "ios") return;
    void follow({ runId, title, projectId, items, status }, getToken);
  }, [enabled, loaded, runId, title, projectId, items, status, getToken]);
}
