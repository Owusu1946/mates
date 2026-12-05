import { activityStatus } from "./activity.logic.ts";
import type { ActivityStatus } from "../places/places.logic.ts";

/**
 * Routines as the API stores them (GET /v1/schedules, apps/api/src/scheduling.ts) and as the page
 * shows them. The API runs a routine every day, on one weekday (ISO, Monday 1 to Sunday 7) or once;
 * the page's days are 0 (Sunday) to 6, with "7:00" for the time.
 */

export type RoutineSpec = { title: string; prompt: string; frequency: "once" | "daily" | "weekly"; timezone: string; time: string; weekday: number | null; onceAt: string | null };
export type RoutineStatus = "draft" | "active" | "paused" | "cancelled" | "finished";
export type ApiRoutine = { id: string; title: string; chatId: string | null; spec: RoutineSpec; version: number; status: RoutineStatus; nextRunAt: string | null };
export type ApiRoutineRun = { id: string; scheduledFor: string; status: string; error: string | null };

export type Routine = {
  id: string;
  name: string;
  task: string;
  /** The mate whose chat it runs in. The API sets this when the routine is made, so the page can't change it. */
  mateId: string | null;
  days: number[];
  time: string;
  on: boolean;
  drafted?: boolean;
  /** When a one-off routine runs; null for repeating ones. */
  once: number | null;
  /** When it runs next, as the API worked it out in the routine's own timezone. */
  nextAt: number | null;
  version: number;
  timezone: string;
};
export type RoutineRun = { id: string; at: number; status: ActivityStatus; summary: string };

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/** Your own timezone, for a routine made here. */
export const deviceTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

/** Ended routines (deleted, or a one-off that ran) aren't listed, as the page has no place for them. */
export const isEnded = (routine: ApiRoutine) => routine.status === "cancelled" || routine.status === "finished";

export function toRoutine(routine: ApiRoutine, mateOf: (chatId: string | null) => string | null): Routine {
  const { spec } = routine;
  return {
    id: routine.id,
    name: spec.title || routine.title,
    task: spec.prompt,
    mateId: mateOf(routine.chatId),
    days: spec.frequency === "daily" ? EVERY_DAY : spec.frequency === "weekly" && spec.weekday ? [spec.weekday % 7] : [],
    time: spec.time.replace(/^0(\d)/, "$1"),
    on: routine.status === "active",
    drafted: routine.status === "draft",
    once: spec.frequency === "once" && spec.onceAt ? new Date(spec.onceAt).getTime() : null,
    nextAt: routine.status === "active" && routine.nextRunAt ? new Date(routine.nextRunAt).getTime() : null,
    version: routine.version,
    timezone: spec.timezone,
  };
}

/**
 * The page's routine as the API's spec, or why it can't be saved. The API repeats every day or on
 * one weekday, so other sets of days can't be kept. A one-off keeps its date.
 */
export function toSpec(routine: Routine): { spec: RoutineSpec } | { error: string } {
  const title = routine.name.trim();
  const prompt = routine.task.trim();
  if (!title || !prompt) return { error: "Give it a name and say what to do." };
  const [hours, minutes] = routine.time.split(":");
  const time = `${(hours ?? "").padStart(2, "0")}:${(minutes ?? "").padStart(2, "0")}`;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "Choose a time." };
  const base = { title, prompt, timezone: routine.timezone, time };
  if (routine.once !== null) return { spec: { ...base, frequency: "once", weekday: null, onceAt: new Date(routine.once).toISOString() } };
  const days = [...new Set(routine.days)];
  if (days.length === 7) return { spec: { ...base, frequency: "daily", weekday: null, onceAt: null } };
  if (days.length === 1) return { spec: { ...base, frequency: "weekly", weekday: days[0] === 0 ? 7 : days[0]!, onceAt: null } };
  return { error: "Routines run every day, or on one day a week." };
}

/** A past run's status in the phone's words (apps/mobile/app/(app)/routine.tsx). */
const RUN_STATUS: Record<string, string> = { done: "Done", failed: "Failed", running: "Running", queued: "Starting", waiting: "Needs you", needs_input: "Needs you", cancelled: "Stopped" };

export function toRun(run: ApiRoutineRun): RoutineRun {
  return { id: run.id, at: new Date(run.scheduledFor).getTime(), status: activityStatus(run.status), summary: RUN_STATUS[run.status] ?? run.status.replace(/_/g, " ") };
}

/** "Once, Fri 14 Nov at 3:00 PM", in the routine's own timezone. */
export function onceText(at: number, timezone: string) {
  const date = new Date(at);
  return `Once, ${date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: timezone })} at ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: timezone })}`;
}
