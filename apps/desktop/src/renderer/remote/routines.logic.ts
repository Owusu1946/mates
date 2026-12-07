import { activityStatus } from "./activity.logic.ts";
import type { ActivityStatus } from "../places/places.logic.ts";


export type RoutineSpec = { title: string; prompt: string; frequency: "once" | "daily" | "weekly"; timezone: string; time: string; weekday: number | null; onceAt: string | null };
export type RoutineStatus = "draft" | "active" | "paused" | "cancelled" | "finished";
export type ApiRoutine = { id: string; title: string; chatId: string | null; spec: RoutineSpec; version: number; status: RoutineStatus; nextRunAt: string | null };
export type ApiRoutineRun = { id: string; scheduledFor: string; status: string; error: string | null };

export type Routine = {
  id: string;
  name: string;
  task: string;
  mateId: string | null;
  days: number[];
  time: string;
  on: boolean;
  drafted?: boolean;
  once: number | null;
  nextAt: number | null;
  version: number;
  timezone: string;
};
export type RoutineRun = { id: string; at: number; status: ActivityStatus; summary: string };

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

export const deviceTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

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

const RUN_STATUS: Record<string, string> = { done: "Done", failed: "Failed", running: "Running", queued: "Starting", waiting: "Needs you", needs_input: "Needs you", cancelled: "Stopped" };

export function toRun(run: ApiRoutineRun): RoutineRun {
  return { id: run.id, at: new Date(run.scheduledFor).getTime(), status: activityStatus(run.status), summary: RUN_STATUS[run.status] ?? run.status.replace(/_/g, " ") };
}

export function onceText(at: number, timezone: string) {
  const date = new Date(at);
  return `Once, ${date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: timezone })} at ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: timezone })}`;
}
