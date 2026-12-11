import type { BuildActivityProps } from "@muse-clone/code-core/timeline";

/** The name the phone gave its Live Activity (`createLiveActivity`); the push must say it. */
export const ACTIVITY_NAME = "MatesBuildActivity";

/** Words alone (the step under way) change often; pushing each would spend Apple's budget. */
export const TEXT_EVERY_MS = 20_000;

const ENDED = new Set(["done", "failed", "stopped"]);

export type LastPush = { tone: string | null; text: string | null; at: number | null };
export type PushPlan = { send: false } | { send: true; event: "update" | "end"; priority: 5 | 10; alert: { title: string; body: string } | null };

/**
 * Whether to push, and how. A new state goes now, and the ones a person should notice (it needs
 * them, it finished) light the screen; new words wait their turn; the ring needs nothing, since iOS
 * fills it by itself.
 */
export function planPush(last: LastPush, next: BuildActivityProps, nowMs: number): PushPlan {
  const ended = ENDED.has(next.tone);
  if (next.tone !== last.tone) {
    const urgent = next.tone === "waiting" || ended;
    const alert = next.tone === "waiting" ? { title: next.title, body: "Your mate needs your OK to carry on." } : next.tone === "done" ? { title: next.title, body: next.url.startsWith("mates://app-view") ? "It's ready. Have a look." : "It's done." } : null;
    return { send: true, event: ended ? "end" : "update", priority: urgent ? 10 : 5, alert };
  }
  if (!ended && next.text !== last.text && (last.at === null || nowMs - last.at >= TEXT_EVERY_MS)) return { send: true, event: "update", priority: 5, alert: null };
  return { send: false };
}

/** The APNs body for an activity made with expo-widgets: its name, and its props as a JSON string. */
export function activityPayload(props: BuildActivityProps, plan: Extract<PushPlan, { send: true }>, nowMs: number) {
  const seconds = Math.floor(nowMs / 1000);
  return {
    aps: {
      timestamp: seconds,
      event: plan.event,
      "content-state": { name: ACTIVITY_NAME, props: JSON.stringify(props) },
      // A finished build stays a while to be tapped, a failed or stopped one less.
      ...(plan.event === "end" ? { "dismissal-date": seconds + (props.tone === "done" ? 30 * 60 : 10 * 60) } : {}),
      ...(plan.alert ? { alert: plan.alert } : {}),
      // Lets the system judge the update stale if nothing follows, and dim it.
      "stale-date": seconds + 15 * 60,
    },
  };
}
