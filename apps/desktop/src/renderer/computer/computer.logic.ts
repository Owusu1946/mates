/**
 * Your computer, as the API has it (apps/api/src/computers.ts): one desktop of your own, shared by
 * all your mates. It turns on for work and pauses when idle, keeping logins and files. One mouse,
 * so one task at a time, and you can take over whenever you like. A task can stop for you: your OK,
 * a sign-in, or a question. Pure, so the panel's rules are tested without React or the network.
 */

/**
 * The API's ComputerView (apps/api/src/computers.ts), declared here: importing the API's type would
 * pull its source into the desktop's build.
 */
export type ComputerGoalView = {
  id: string;
  goal: string;
  status: "queued" | "running" | "waiting" | "done" | "failed" | "cancelled";
  waitingFor: "approval" | "login" | "question" | "user_control" | null;
  question: string | null;
  mateId: string | null;
  step: string | null;
  chatId: string | null;
};
export type ComputerView = {
  state: "off" | "starting" | "on" | "stopping" | "archived" | "error";
  controller: "mate" | "user";
  liveUrl: string | null;
  error: string | null;
  since: string;
  setup: boolean;
  goal: ComputerGoalView | null;
};
/** GET /v1/computer: the computer, or that this plan doesn't include one. */
export type ComputerStatus = { available: false } | ({ available: true } & ComputerView);
export type ComputerPlace = "cloud" | "thisPC";

/** How often to ask again: quickly while it changes or someone watches, slowly while it's off. */
export function pollEvery(status: ComputerStatus | undefined, watching: boolean): number {
  if (!status?.available) return 5 * 60_000;
  if (status.state === "starting" || status.state === "stopping") return 2_000;
  if (status.goal || watching) return 3_000;
  return status.state === "on" ? 10_000 : 30_000;
}

/** Whether a mate is doing something on it right now (the header's busy dot). */
export const isBusy = (view: ComputerView | null) => !!view && view.state === "on" && view.goal?.status === "running";

/** Whether a task is waiting on you: an OK, a sign-in or an answer (not just your hand on the mouse). */
export const needsYou = (goal: ComputerGoalView | null | undefined) => goal?.status === "waiting" && goal.waitingFor !== "user_control";

export const youHaveTheMouse = (view: ComputerView | null) => !!view && view.state === "on" && view.controller === "user";

export type StatusLine = { text: string; tone: "off" | "busy" | "ok" | "needs" | "you" };

/** The line under "Your computer": off, starting, who's using it, or that it needs you. */
export function statusLine(view: ComputerView | null, driver: string | null): StatusLine {
  if (!view || view.state === "off" || view.state === "archived") return { text: "Off", tone: "off" };
  if (view.state === "starting") return { text: view.setup ? "Setting up" : "Starting", tone: "busy" };
  if (view.state === "stopping") return { text: "Turning off", tone: "busy" };
  if (view.state === "error") return { text: "Needs a restart", tone: "needs" };
  if (youHaveTheMouse(view)) return { text: "You have the mouse", tone: "you" };
  if (needsYou(view.goal)) return { text: `${driver ?? "Your mate"} needs you`, tone: "needs" };
  if (view.goal?.status === "running") return { text: `${driver ?? "Your mate"} is using it`, tone: "busy" };
  if (view.goal?.status === "queued") return { text: "Getting ready", tone: "busy" };
  return { text: "On", tone: "ok" };
}

/** What the phone shows while it starts (apps/mobile/app/(app)/computer.tsx), by seconds since it started. */
const BOOT_STEPS = [
  { at: 15, label: "Almost there" },
  { at: 8, label: "Starting the desktop" },
  { at: 3, label: "Powering on" },
];

/**
 * The boot step for how long it's been starting. The start time is the server's, so a clock a little
 * behind it reads as negative: that's still the first step.
 */
export const bootStep = (elapsedMs: number) => BOOT_STEPS.find((step) => elapsedMs / 1000 >= step.at)?.label ?? "Waking your computer";

/** What a waiting task asks of you, as a title. */
export const WAITING_TITLE = { approval: "Your OK is needed", login: "Sign in to continue", question: "A quick question" } as const;
