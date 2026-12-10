import type { CodeItem } from "../items.ts";
import { runLine } from "./line.ts";

/**
 * What a run's Live Activity shows on the Lock Screen and in the Dynamic Island, worked out the
 * same way on the phone (while it's open) and on the server (by push, while it's locked).
 *
 * The ring is a SwiftUI `ProgressView(timerInterval:)`: iOS fills it by itself between `from` and
 * `to`, with no app or push, so it moves smoothly on a budget of a few pushes. Each update moves the
 * interval so the ring stays where it was and carries on at a pace that suits the run.
 */

export type ActivityTone = "working" | "waiting" | "done" | "failed" | "stopped";

export type BuildActivityProps = {
  runId: string;
  /** What's being built: the project's name. */
  title: string;
  /** What it's doing, in plain words, or how it ended. */
  text: string;
  tone: ActivityTone;
  /** The ring fills from `from` to `to` (ms) while working; otherwise it holds at `value`. */
  from: number;
  to: number;
  value: number;
  /** Opens the run, or once it's done, what it built. */
  url: string;
};

/** A fresh run's guess at how long it takes, until there's history to go on. */
export const DEFAULT_ESTIMATE_MS = 3 * 60_000;

/** The ring never claims more than this while the work goes on. */
const CAP = 0.96;

/** How far along the stages alone say it is: checking the work means most of it is done. */
const STAGE_FLOOR: Record<string, number> = { queued: 0.02, cloning: 0.04, coding: 0.1, checking: 0.8, pushing: 0.9 };

/** How long runs take, from the last few that finished: their middle, kept between 1 and 15 minutes. */
export function estimateFrom(durationsMs: number[]): number {
  const usable = durationsMs.filter((ms) => Number.isFinite(ms) && ms > 0).sort((a, b) => a - b);
  if (!usable.length) return DEFAULT_ESTIMATE_MS;
  const middle = usable[Math.floor(usable.length / 2)]!;
  return Math.min(15 * 60_000, Math.max(60_000, middle));
}

/**
 * How full the ring is now: by time, steady up to 85% at the estimate, then slowing (a long run
 * creeps on, never sits full), and never behind what its stage says.
 */
export function ringValue(elapsedMs: number, estimateMs: number, stage: string): number {
  const elapsed = Math.max(0, elapsedMs);
  const byTime = elapsed <= estimateMs ? 0.85 * (elapsed / estimateMs) : 0.85 + 0.1 * (1 - Math.exp(-(elapsed - estimateMs) / estimateMs));
  return Math.min(CAP, Math.max(byTime, STAGE_FLOOR[stage] ?? 0));
}

/** The interval that shows `value` now and fills the rest over a stretch that grows as a run runs long. */
export function ringInterval(nowMs: number, value: number, elapsedMs: number, estimateMs: number) {
  const rest = Math.max(60_000, Math.max(estimateMs, elapsedMs) * 1.2) * (1 - value);
  const to = nowMs + rest;
  const from = nowMs - (value * rest) / (1 - value);
  return { from: Math.round(from), to: Math.round(to) };
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The run's place in the app: the run while it works, what it built once it's done. */
export function activityUrl(runId: string, title: string, projectId: string | null, done: boolean) {
  const name = encodeURIComponent(title);
  if (done && projectId) return `mates://app-view?projectId=${encodeURIComponent(projectId)}&name=${name}`;
  return `mates://run/${encodeURIComponent(runId)}?name=${name}${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`;
}

export function buildActivity(input: { runId: string; title: string; projectId: string | null; items: CodeItem[]; status: string; startedAtMs: number; estimateMs: number; nowMs: number }): BuildActivityProps {
  const { runId, title, projectId, items, status, startedAtMs, estimateMs, nowMs } = input;
  const line = runLine(items, status, title, null);
  const elapsed = nowMs - startedAtMs;
  const value = ringValue(elapsed, estimateMs, status);
  const held = (tone: ActivityTone, text: string, at: number) => ({ runId, title, text, tone, from: nowMs, to: nowMs, value: at, url: activityUrl(runId, title, projectId, tone === "done") });
  if (line.tone === "waiting") return held("waiting", "Needs your OK", value);
  if (line.tone === "done") return held("done", projectId ? "Ready. Have a look" : "Done", 1);
  if (line.tone === "failed") return held("failed", "Couldn’t finish", value);
  if (line.tone === "stopped") return held("stopped", "Stopped", value);
  return { runId, title, text: clip(line.text, 48), tone: "working", ...ringInterval(nowMs, value, elapsed, estimateMs), value, url: activityUrl(runId, title, projectId, false) };
}
