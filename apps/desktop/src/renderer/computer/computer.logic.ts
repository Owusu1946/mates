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
export type ComputerStatus = { available: false } | ({ available: true } & ComputerView);
export type ComputerPlace = "cloud" | "thisPC";

export function pollEvery(status: ComputerStatus | undefined, watching: boolean): number {
  if (!status?.available) return 5 * 60_000;
  if (status.state === "starting" || status.state === "stopping") return 2_000;
  if (status.goal || watching) return 3_000;
  return status.state === "on" ? 10_000 : 30_000;
}

export const isBusy = (view: ComputerView | null) => !!view && view.state === "on" && view.goal?.status === "running";

export const needsYou = (goal: ComputerGoalView | null | undefined) => goal?.status === "waiting" && goal.waitingFor !== "user_control";

export const youHaveTheMouse = (view: ComputerView | null) => !!view && view.state === "on" && view.controller === "user";

export type StatusLine = { text: string; tone: "off" | "busy" | "ok" | "needs" | "you" };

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

const BOOT_STEPS = [
  { at: 15, label: "Almost there" },
  { at: 8, label: "Starting the desktop" },
  { at: 3, label: "Powering on" },
];

export const bootStep = (elapsedMs: number) => BOOT_STEPS.find((step) => elapsedMs / 1000 >= step.at)?.label ?? "Waking your computer";

export const WAITING_TITLE = { approval: "Your OK is needed", login: "Sign in to continue", question: "A quick question" } as const;
