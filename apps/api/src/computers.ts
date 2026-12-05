import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { computerGoals, computers, pcDevices, type ComputerGoalStatus, type PcGrants } from "./db/schema.js";
import * as daytona from "./desktop/daytona.js";
import * as e2b from "./desktop/e2b.js";
import { connectPcDesktop, PcDesktopError } from "./desktop/pc.js";
import type { Desktop } from "./desktop/types.js";
import { callPc } from "./pc/pc-call.js";
import { computerUsageLeft, userPlan } from "./usage/gate.js";
import { canUseComputer, type PlanId } from "./usage/plans.js";
import { perMinute } from "./usage/prices.js";
import { recordUsage } from "./usage/record.js";

/**
 * Each user's desktop: created on first use, started for work, stopped when idle. Its disk keeps
 * Chrome's logins and the files between goals. One mouse, so one controller at a time: a mate, or
 * the user after Take over.
 */

export type Computer = typeof computers.$inferSelect;
export type ComputerGoal = typeof computerGoals.$inferSelect;

/** How long a desktop nobody uses or watches stays on before the sweeper stops it. */
export const IDLE_STOP_MS = 5 * 60_000;
/**
 * The longest a desktop stays on without a task, even with the live view open (a phone left on a
 * desk). An hour by default, E2B Hobby's own limit; COMPUTER_MAX_ON_MS raises it on a bigger plan.
 */
export const MAX_ON_MS = Number(process.env.COMPUTER_MAX_ON_MS) > 0 ? Number(process.env.COMPUTER_MAX_ON_MS) : 60 * 60_000;
/** After a task ends, the desktop stays on this long for a follow-up, unless someone is using or watching it. */
export const AFTER_GOAL_MS = 2 * 60_000;
/** The lastActiveAt a finished task leaves, so the idle sweep stops the desktop AFTER_GOAL_MS later. */
export const afterGoalActivity = (now: number) => new Date(now - (IDLE_STOP_MS - AFTER_GOAL_MS));
/** The sweep charges a running desktop once at least this much time has built up. */
const CHARGE_EVERY_MS = 60_000;
/** A poll this recent means someone has the live view open. */
export const WATCHING_MS = 10_000;
const STOPPING_WAIT_MS = 90_000;
/** A start that hasn't finished in this long, and isn't running in this process, is picked up again. */
export const START_STALE_MS = 90_000;
/** How often a watched desktop resets the provider's idle timer and is checked against its own state. */
const PROVIDER_CHECK_MS = 60_000;
export const LIVE_GOAL: ComputerGoalStatus[] = ["running", "waiting"];

/**
 * Which service runs the desktops. COMPUTER_PROVIDER picks it for new desktops; each computer
 * remembers its own (computers.provider), so both run side by side and switching back is one setting.
 * A computer on the other service moves on its next start (see bringUp).
 */
export type ProviderName = "daytona" | "e2b";
export const activeProviderName = (): ProviderName => (process.env.COMPUTER_PROVIDER === "daytona" ? "daytona" : "e2b");

export const computerConfigured = () => desktopProviders[activeProviderName()].configured();
export const computerAvailable = (plan: PlanId) => computerConfigured() && canUseComputer(plan);

// ── What the lifecycle depends on, injectable so it can be tested without a provider ──────

export type ComputerStore = {
  byUser(userId: string): Promise<Computer | null>;
  create(userId: string): Promise<Computer>;
  /** Writes `values` only when the row still matches `expect` (compare-and-set); null if it didn't. */
  update(id: string, values: Partial<Computer>, expect?: Partial<Pick<Computer, "state" | "controller">>): Promise<Computer | null>;
  liveGoal(computerId: string): Promise<ComputerGoal | null>;
  updateGoal(id: string, values: Partial<ComputerGoal>, expect?: Partial<Pick<ComputerGoal, "status" | "waitingFor">>): Promise<ComputerGoal | null>;
  /** Computers on with no live goal that nobody has used or watched since `before`, or on since `onBefore`. */
  idleSince(before: Date, onBefore: Date): Promise<Computer[]>;
  /** Every computer that's on, for charging its time as it goes. */
  running(): Promise<Computer[]>;
};

export type DesktopProvider = {
  create(userId: string): Promise<{ providerId: string; snapshot: string }>;
  start(providerId: string): Promise<Desktop>;
  attach(providerId: string): Promise<Desktop>;
  stop(providerId: string): Promise<void>;
  liveUrl(providerId: string, viewOnly: boolean): Promise<{ url: string; token: string; expiresAt: number }>;
  expireLiveUrl(providerId: string, token: string): Promise<void>;
  /** The provider's own state ("started", "stopped"…), or "gone" if the desktop was deleted. */
  state(providerId: string): Promise<string | undefined>;
  keepAlive(providerId: string): Promise<void>;
  /** The error means the desktop no longer exists, so a new one has to be made. */
  isGone(error: unknown): boolean;
  /** Deletes the desktop and its disk for good. Already gone counts as done. */
  delete(providerId: string): Promise<void>;
  /** A plain sentence for a failure, safe to show the user. */
  error(error: unknown): string;
  configured(): boolean;
};

export type ComputerDeps = {
  store: ComputerStore; providers: Record<ProviderName, DesktopProvider>; active: ProviderName; record: typeof recordUsage; now(): number;
  /** Whether the owner may keep a desktop on (the computer's own usage check); missing means yes. */
  usageLeft?(userId: string): Promise<boolean>;
};

/** The service a computer's desktop lives on. */
const providerOf = (computer: Pick<Computer, "provider">, deps: ComputerDeps) => deps.providers[computer.provider as ProviderName] ?? deps.providers.daytona;

export const dbComputerStore: ComputerStore = {
  byUser: async (userId) => (await getDb().select().from(computers).where(eq(computers.clerkUserId, userId)))[0] ?? null,
  async create(userId) {
    const [row] = await getDb().insert(computers).values({ clerkUserId: userId }).onConflictDoNothing().returning();
    return row ?? (await dbComputerStore.byUser(userId))!;
  },
  async update(id, values, expect) {
    const where = [eq(computers.id, id)];
    if (expect?.state) where.push(eq(computers.state, expect.state));
    if (expect?.controller) where.push(eq(computers.controller, expect.controller));
    // Activity stamps (polls, a mate's steps) aren't changes of state: updatedAt is "since" for
    // the app's boot timer and the stale-start check, so they mustn't move it.
    const activityOnly = Object.keys(values).every((key) => key === "lastViewedAt" || key === "lastActiveAt" || key === "chargedUntil");
    const [row] = await getDb().update(computers).set(activityOnly ? values : { ...values, updatedAt: new Date() }).where(and(...where)).returning();
    return row ?? null;
  },
  // The cloud computer's own goal: one on the user's PC (place "pc") never holds or shows on it.
  liveGoal: async (computerId) =>
    (await getDb().select().from(computerGoals).where(and(eq(computerGoals.computerId, computerId), eq(computerGoals.place, "cloud"), inArray(computerGoals.status, LIVE_GOAL))))[0] ?? null,
  async updateGoal(id, values, expect) {
    const where = [eq(computerGoals.id, id)];
    if (expect?.status) where.push(eq(computerGoals.status, expect.status));
    if (expect?.waitingFor) where.push(eq(computerGoals.waitingFor, expect.waitingFor));
    const [row] = await getDb().update(computerGoals).set({ ...values, updatedAt: new Date() }).where(and(...where)).returning();
    return row ?? null;
  },
  idleSince: (before, onBefore) =>
    getDb().select().from(computers).where(and(
      eq(computers.state, "on"),
      or(
        and(lt(sql`COALESCE(${computers.lastActiveAt}, ${computers.updatedAt})`, before), lt(sql`COALESCE(${computers.lastViewedAt}, ${computers.updatedAt})`, before)),
        lt(computers.onSince, onBefore),
      ),
      sql`NOT EXISTS (SELECT 1 FROM ${computerGoals} WHERE ${computerGoals.computerId} = ${computers.id} AND ${computerGoals.place} = 'cloud' AND ${computerGoals.status} IN ('running','waiting'))`,
    )),
  running: () => getDb().select().from(computers).where(eq(computers.state, "on")),
};

export const desktopProviders: Record<ProviderName, DesktopProvider> = {
  daytona: {
    create: daytona.createDesktopSandbox,
    start: daytona.startDesktop,
    attach: daytona.attachDesktop,
    stop: daytona.stopDesktop,
    liveUrl: daytona.liveUrl,
    expireLiveUrl: daytona.expireLiveUrl,
    state: daytona.desktopState,
    keepAlive: daytona.keepDesktopAlive,
    isGone: daytona.desktopGone,
    delete: daytona.deleteDesktop,
    error: daytona.desktopError,
    configured: daytona.daytonaConfigured,
  },
  e2b: {
    create: e2b.createDesktopSandbox,
    start: e2b.startDesktop,
    attach: e2b.attachDesktop,
    stop: e2b.stopDesktop,
    liveUrl: e2b.liveUrl,
    expireLiveUrl: e2b.expireLiveUrl,
    state: e2b.desktopState,
    keepAlive: e2b.keepDesktopAlive,
    isGone: e2b.desktopGone,
    delete: e2b.deleteDesktop,
    error: e2b.desktopError,
    configured: e2b.e2bConfigured,
  },
};

export const realComputerDeps = (): ComputerDeps => ({ store: dbComputerStore, providers: desktopProviders, active: activeProviderName(), record: recordUsage, now: () => Date.now(), usageLeft: computerUsageLeft });

export class ComputerError extends Error {}

/** What went wrong, for the log: the error's kind, status and message (no request or key). */
export function errorDetail(error: unknown) {
  if (!(error instanceof Error)) return { message: String(error).slice(0, 300) };
  return { name: error.constructor.name, status: (error as { statusCode?: number }).statusCode, message: error.message.slice(0, 300) };
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────────────────

/** Starts in flight in this process, so a tap on Turn on and a mate's goal share one start. */
const inFlight = new Map<string, Promise<{ computer: Computer; desktop: Desktop }>>();

/** The user's desktop, on and ready for input. Creates it on first use. */
export function ensureComputer(userId: string, deps = realComputerDeps()): Promise<{ computer: Computer; desktop: Desktop }> {
  const running = inFlight.get(userId);
  if (running) return running;
  const work = bringUp(userId, deps).finally(() => inFlight.delete(userId));
  inFlight.set(userId, work);
  return work;
}

async function bringUp(userId: string, deps: ComputerDeps): Promise<{ computer: Computer; desktop: Desktop }> {
  let row = (await deps.store.byUser(userId)) ?? (await deps.store.create(userId));
  // The sweeper may be stopping it right now; starting mid-stop would race the provider.
  const deadline = deps.now() + STOPPING_WAIT_MS;
  while (row.state === "stopping" && deps.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    row = (await deps.store.byUser(userId))!;
  }
  try {
    if (row.state !== "on") row = (await deps.store.update(row.id, { state: "starting", error: null }))!;
    // On the other service since the switch: a fresh desktop there, and the old one deleted.
    if (row.providerId && row.provider !== deps.active) row = await moveDesktop(row, deps);
    let desktop: Desktop;
    try {
      if (!row.providerId) row = await createDesktop(row, deps);
      desktop = await providerOf(row, deps).start(row.providerId!);
    } catch (error) {
      // Deleted on the provider's side (by hand, or lost): make a new one rather than failing forever.
      if (!row.providerId || !providerOf(row, deps).isGone(error)) throw error;
      row = await createDesktop(row, deps);
      desktop = await providerOf(row, deps).start(row.providerId!);
    }
    const now = new Date(deps.now());
    row = (await deps.store.update(row.id, { state: "on", onSince: row.onSince ?? now, lastActiveAt: now, error: null }))!;
    return { computer: row, desktop };
  } catch (error) {
    const message = providerOf(row, deps).error(error);
    // The user sees a plain sentence; the log keeps what actually went wrong.
    console.error("computer_start_failed", { id: row.id, provider: row.provider, error: errorDetail(error) });
    await deps.store.update(row.id, { state: "error", error: message });
    throw new ComputerError(message);
  }
}

/** New desktops are made on the active service. */
async function createDesktop(row: Computer, deps: ComputerDeps) {
  const created = await deps.providers[deps.active].create(row.clerkUserId);
  return (await deps.store.update(row.id, { provider: deps.active, providerId: created.providerId, snapshot: created.snapshot, onSince: null }))!;
}

/**
 * Leaves the old service: its desktop is deleted (its logins and files go with it), and the row is
 * cleared for a new one on the active service. A failed delete doesn't hold the user up; the old
 * desktop stops on its own there.
 */
async function moveDesktop(row: Computer, deps: ComputerDeps) {
  const old = providerOf(row, deps);
  try {
    await old.delete(row.providerId!);
  } catch {
    console.warn("computer_move_delete_failed", { id: row.id, from: row.provider });
  }
  return (await deps.store.update(row.id, { provider: deps.active, providerId: null, snapshot: null }))!;
}

/**
 * Turns the computer on from the app, for the user to use themselves. Answers at once with the
 * computer "starting" (a first start can take a minute); the app watches it come on by polling.
 * With no task on it, the user has the mouse from the first frame.
 */
export async function startFromApp(userId: string, deps = realComputerDeps()) {
  const row = (await deps.store.byUser(userId)) ?? (await deps.store.create(userId));
  const goal = await deps.store.liveGoal(row.id);
  if (row.state === "on") {
    if (!goal) await deps.store.update(row.id, { controller: "user", lastActiveAt: new Date(deps.now()) });
    return computerView(userId, deps, { watching: true });
  }
  if (row.state !== "stopping") {
    await deps.store.update(row.id, { state: "starting", error: null, ...(goal ? {} : { controller: "user" as const }) });
  }
  void ensureComputer(userId, deps).catch(() => undefined);
  return computerView(userId, deps, { watching: true });
}

/**
 * Charges the time a desktop has been on since it was last charged, and records how far that is.
 * Each span is keyed by where it starts, so a sweep and a stop racing over one span charge it once.
 * The first span charges at least a minute, as a stop always did.
 */
async function chargeTime(computer: Computer, deps: ComputerDeps, atLeastMs = 0): Promise<Computer> {
  if (!computer.onSince) return computer;
  const onSince = computer.onSince.getTime();
  const from = Math.max(onSince, computer.chargedUntil?.getTime() ?? 0);
  const until = deps.now();
  if (until - from <= 0 || until - from < atLeastMs) return computer;
  const seconds = Math.round((until - from) / 1000);
  void deps.record({
    userId: computer.clerkUserId, source: "computer", provider: computer.provider as ProviderName, ref: computer.id, seconds,
    costMicros: perMinute("COMPUTER_MINUTE", seconds, from === onSince ? 60 : 0), estimated: true, key: `computer:${computer.id}:${from}`,
  });
  return (await deps.store.update(computer.id, { chargedUntil: new Date(until) })) ?? computer;
}

/** Stops the desktop and charges the rest of the time it was on, once. Safe to call twice. */
export async function stopComputer(computer: Computer, deps = realComputerDeps()) {
  const claimed = await deps.store.update(computer.id, { state: "stopping" }, { state: "on" })
    ?? await deps.store.update(computer.id, { state: "stopping" }, { state: "error" });
  if (!claimed) return;
  await dropLiveUrls(claimed, deps);
  let stopped = true;
  try {
    if (claimed.providerId) await providerOf(claimed, deps).stop(claimed.providerId);
  } catch {
    stopped = false;
  }
  await chargeTime(claimed, deps);
  // A failed stop leaves it marked error, and the provider's own auto-stop (or pause) is the backstop.
  await deps.store.update(claimed.id, stopped
    ? { state: "off", onSince: null, chargedUntil: null, controller: "mate", error: null }
    : { state: "error", onSince: null, chargedUntil: null, controller: "mate", error: "The computer didn't stop cleanly; it will stop on its own." });
}

/**
 * Run by the dispatcher every minute. Stops every desktop nobody has used or watched for
 * IDLE_STOP_MS (a finished task leaves AFTER_GOAL_MS), and any on past MAX_ON_MS with no task.
 * Charges the others for their time so far, so a desktop that never stops cleanly is still paid
 * for, and turns off one whose owner is out of usage with no task on it (a task stops itself).
 * Returns how many idle desktops it stopped.
 */
export async function sweepComputers(deps = realComputerDeps()) {
  const idle = await deps.store.idleSince(new Date(deps.now() - IDLE_STOP_MS), new Date(deps.now() - MAX_ON_MS));
  for (const computer of idle) await stopComputer(computer, deps).catch(() => console.warn("computer_stop_failed", { id: computer.id }));
  const stopped = new Set(idle.map((computer) => computer.id));
  for (const computer of await deps.store.running()) {
    if (stopped.has(computer.id)) continue;
    try {
      const charged = await chargeTime(computer, deps, CHARGE_EVERY_MS);
      if (deps.usageLeft && !(await deps.store.liveGoal(computer.id)) && !(await deps.usageLeft(computer.clerkUserId))) await stopComputer(charged, deps);
    } catch {
      console.warn("computer_charge_failed", { id: computer.id });
    }
  }
  return idle.length;
}

// ── Live view and take-over ───────────────────────────────────────────────────────────────

const liveUrls = new Map<string, { url: string; token: string; expiresAt: number }>();
// Keyed by the sandbox, so a recreated desktop never gets an old link.
const cacheKey = (providerId: string, viewOnly: boolean) => `${providerId}:${viewOnly ? "view" : "control"}`;

async function dropLiveUrls(computer: Computer, deps: ComputerDeps, only?: "control") {
  if (!computer.providerId) return;
  for (const viewOnly of only ? [false] : [true, false]) {
    const key = cacheKey(computer.providerId, viewOnly);
    const cached = liveUrls.get(key);
    liveUrls.delete(key);
    if (cached) await providerOf(computer, deps).expireLiveUrl(computer.providerId, cached.token).catch(() => undefined);
  }
}

/** A live-view link, reused while it has a minute left so the phone doesn't reload the stream. */
async function liveUrlFor(computer: Computer, viewOnly: boolean, deps: ComputerDeps) {
  if (computer.state !== "on" || !computer.providerId) return null;
  // A mate has the mouse: the user's control link from before stops working.
  if (viewOnly && liveUrls.has(cacheKey(computer.providerId, false))) await dropLiveUrls(computer, deps, "control");
  const key = cacheKey(computer.providerId, viewOnly);
  const cached = liveUrls.get(key);
  if (cached && cached.expiresAt - deps.now() > 60_000) return cached.url;
  const fresh = await providerOf(computer, deps).liveUrl(computer.providerId, viewOnly);
  liveUrls.set(key, fresh);
  return fresh.url;
}

/** Who has the mouse. Only a live task can hold it for a mate; with none, it's always the user's. */
const controllerOf = (computer: Computer, goal: ComputerGoal | null): Computer["controller"] => (goal ? computer.controller : "user");

/**
 * Resets the provider's own pause timer (E2B pauses a sandbox after E2B_TIMEOUT_MS, 15 minutes by
 * default) while a mate works on the desktop, watched or not: otherwise a long task outlives it, the
 * desktop pauses under the mate and the task stops.
 */
export async function keepComputerAlive(computer: Computer, deps = realComputerDeps()) {
  if (computer.state === "on" && computer.providerId) await providerOf(computer, deps).keepAlive(computer.providerId);
}

const lastProviderCheck = new Map<string, number>();

/**
 * While someone watches a desktop that's on: resets the provider's idle timer (the user may be
 * working by hand, which it can't see), and notices one that stopped or vanished behind our back.
 * At most once a minute per desktop. Returns the row as it now stands.
 */
async function checkProvider(computer: Computer, deps: ComputerDeps): Promise<Computer> {
  if (computer.state !== "on" || !computer.providerId) return computer;
  const last = lastProviderCheck.get(computer.providerId) ?? 0;
  if (deps.now() - last < PROVIDER_CHECK_MS) return computer;
  lastProviderCheck.set(computer.providerId, deps.now());
  try {
    const provider = providerOf(computer, deps);
    const state = await provider.state(computer.providerId);
    if (state === "started") {
      await provider.keepAlive(computer.providerId);
      return computer;
    }
    if (state === "starting") return computer;
    // Stopped or paused (the provider's own backstop) or deleted: charge the time it was on and show it off.
    await stopComputer(computer, deps);
    if (state === "gone") return (await deps.store.update(computer.id, { providerId: null, snapshot: null, state: "off", error: null })) ?? computer;
    return (await deps.store.byUser(computer.clerkUserId)) ?? computer;
  } catch {
    // The provider is unreachable for a moment; the next check tries again.
    return computer;
  }
}

export type ComputerView = {
  state: Computer["state"];
  controller: Computer["controller"];
  liveUrl: string | null;
  error: string | null;
  /** When the state last changed, for "Waking your computer… 0:12". */
  since: string;
  /** The first start ever: the desktop is being made, which takes longer. */
  setup: boolean;
  goal: {
    id: string; goal: string; status: ComputerGoal["status"]; waitingFor: ComputerGoal["waitingFor"]; question: string | null;
    mateId: string | null; step: string | null; chatId: string | null;
  } | null;
};

/**
 * What the app shows. `watching` means the live view is on screen: that keeps an idle desktop on,
 * slows the mate to a pace people can follow, and keeps the provider from auto-stopping it.
 */
export async function computerView(userId: string, deps = realComputerDeps(), options: { watching?: boolean } = {}): Promise<ComputerView> {
  let computer = await deps.store.byUser(userId);
  if (!computer) return { state: "off", controller: "user", liveUrl: null, error: null, since: new Date(deps.now()).toISOString(), setup: true, goal: null };
  if (options.watching) computer = (await deps.store.update(computer.id, { lastViewedAt: new Date(deps.now()) })) ?? computer;
  // A start whose process died (a deploy, a crash) is picked up again rather than spinning forever.
  if (computer.state === "starting" && !inFlight.has(userId) && deps.now() - computer.updatedAt.getTime() > START_STALE_MS) {
    void ensureComputer(userId, deps).catch(() => undefined);
  }
  if (options.watching) computer = await checkProvider(computer, deps);
  const goal = await deps.store.liveGoal(computer.id);
  const controller = controllerOf(computer, goal);
  let liveUrl: string | null = null;
  try {
    liveUrl = await liveUrlFor(computer, controller !== "user", deps);
  } catch {
    // Signing failed for a moment; the next poll gets one. Check the desktop is still there soon.
    if (computer.providerId) lastProviderCheck.delete(computer.providerId);
  }
  return {
    state: computer.state,
    controller,
    liveUrl,
    error: computer.state === "error" ? computer.error : null,
    since: computer.updatedAt.toISOString(),
    setup: !computer.providerId || (computer.state === "starting" && !computer.lastActiveAt),
    goal: goal ? {
      id: goal.id, goal: goal.goal, status: goal.status, waitingFor: goal.waitingFor, question: goal.question ?? null,
      mateId: goal.mateId, step: goal.steps.at(-1)?.label ?? null, chatId: goal.chatId ?? null,
    } : null,
  };
}

/** Hands the mouse to the user. The mate pauses at its next step and waits for Hand back. */
export async function takeOver(userId: string, deps = realComputerDeps()) {
  const computer = await deps.store.byUser(userId);
  if (!computer || computer.state !== "on") throw new ComputerError("The computer is off. Turn it on first.");
  await deps.store.update(computer.id, { controller: "user", lastActiveAt: new Date(deps.now()) }, { controller: "mate" });
  const goal = await deps.store.liveGoal(computer.id);
  if (goal?.status === "running") await deps.store.updateGoal(goal.id, { status: "waiting", waitingFor: "user_control", question: null }, { status: "running" });
  return computerView(userId, deps, { watching: true });
}

/** Gives the mouse back. A goal paused for take-over carries on, looking at the screen afresh first. */
export async function handBack(userId: string, deps = realComputerDeps()) {
  const computer = await deps.store.byUser(userId);
  if (!computer) throw new ComputerError("There's no computer yet.");
  const goal = await deps.store.liveGoal(computer.id);
  // With no task there's no one to hand back to; the user keeps the mouse.
  if (!goal) return computerView(userId, deps, { watching: true });
  const claimed = await deps.store.update(computer.id, { controller: "mate", lastActiveAt: new Date(deps.now()) }, { controller: "user" });
  if (claimed) await dropLiveUrls(claimed, deps, "control");
  if (goal.waitingFor === "user_control") await deps.store.updateGoal(goal.id, { status: "running", waitingFor: null, reply: "handback" }, { waitingFor: "user_control" });
  return computerView(userId, deps, { watching: true });
}

export const INPUT_KEYS = ["Enter", "Tab", "Backspace", "Escape", "Up", "Down", "Left", "Right"] as const;

/**
 * Typing from the app while the user has the mouse: passwords, codes, anything private. It goes
 * straight to the focused field and is never stored, logged or shown to a model.
 */
export async function computerInput(userId: string, input: { text?: string; key?: (typeof INPUT_KEYS)[number] }, deps = realComputerDeps()) {
  const computer = await deps.store.byUser(userId);
  if (!computer || computer.state !== "on" || !computer.providerId) throw new ComputerError("The computer is off.");
  if (controllerOf(computer, await deps.store.liveGoal(computer.id)) !== "user") throw new ComputerError("Take over the computer before typing.");
  const desktop = await providerOf(computer, deps).attach(computer.providerId);
  if (input.text) await desktop.type(input.text);
  if (input.key) await desktop.press(input.key.toLowerCase());
  await deps.store.update(computer.id, { lastActiveAt: new Date(deps.now()) });
}

/** Turns the desktop off from the app. A task on it is cancelled too; its worker notices and closes it. */
export async function stopFromApp(userId: string, deps = realComputerDeps()) {
  const computer = await deps.store.byUser(userId);
  if (!computer) return computerView(userId, deps);
  const goal = await deps.store.liveGoal(computer.id);
  if (goal) await deps.store.updateGoal(goal.id, { cancelRequested: true });
  if (computer.state === "starting") {
    // Let the start finish, then turn it off, so the provider is never stopped mid-start.
    const running = inFlight.get(userId);
    if (running) void running.then(({ computer: on }) => stopComputer(on, deps)).catch(() => undefined);
    else await deps.store.update(computer.id, { state: "off", error: null });
  } else {
    await stopComputer(computer, deps);
  }
  return computerView(userId, deps);
}

/** Deletes the user's desktop and everything on it (logins, files), for account deletion. */
export async function deleteComputerFor(userId: string) {
  const computer = await dbComputerStore.byUser(userId);
  if (!computer?.providerId) return;
  const provider = desktopProviders[computer.provider as ProviderName];
  if (provider?.configured()) await provider.delete(computer.providerId);
}

// ── This PC: the user's own computer, through the desktop app ────────────────────────────

/**
 * A goal on the user's PC runs on the desktop app's link (pc/pc-link.ts), not on a provider: nothing
 * is created, started, stopped or charged per minute (the model's own usage is metered as always).
 */

export type PcCandidate = { id: string; paused: boolean; grants: PcGrants; capabilities: string[] };
/** How the PC answered just now: online, offline (not linked), or paused (linked, but the user paused mates). */
export type PcReach = "online" | "offline" | "paused";

export const PC_NOT_CONNECTED = "Your PC isn't connected. Open Mates on your PC and sign in.";
export const PC_PAUSED = "Your PC is paused. Resume it in Mates on your PC.";
export const PC_NO_SCREEN = "Your PC hasn't allowed screen use. Turn on See the screen in Mates on your PC.";
export const PC_NO_DRIVER = "Mates on your PC can't use its screen yet (Windows only for now, on the latest app).";

/**
 * The PC a goal runs on: the most recently seen one (rows come newest first) that's online, not
 * paused, able to drive its screen and allowed to. Otherwise the plainest reason it can't.
 */
export function choosePcDevice(rows: readonly PcCandidate[], reach: ReadonlyMap<string, PcReach>): { deviceId: string } | { error: string } {
  const linked = rows.filter((row) => reach.get(row.id) === "online" || reach.get(row.id) === "paused");
  if (!linked.length) return { error: PC_NOT_CONNECTED };
  const running = linked.filter((row) => !row.paused && reach.get(row.id) === "online");
  if (!running.length) return { error: PC_PAUSED };
  const capable = running.filter((row) => row.capabilities.includes("screen"));
  if (!capable.length) return { error: PC_NO_DRIVER };
  const allowed = capable.find((row) => row.grants.screen === true);
  return allowed ? { deviceId: allowed.id } : { error: PC_NO_SCREEN };
}

/** At most this many of the user's PCs are asked whether they're there, newest first. */
const PC_PROBE_LIMIT = 3;
const PC_PROBE_TIMEOUT_MS = 5_000;

export type PcDeps = {
  devices(userId: string): Promise<PcCandidate[]>;
  call(userId: string, deviceId: string, method: string, params: unknown, timeoutMs?: number): Promise<unknown>;
};

export const realPcDeps = (): PcDeps => ({
  devices: async (userId) =>
    (await getDb().select({ id: pcDevices.id, paused: pcDevices.paused, grants: pcDevices.grants, capabilities: pcDevices.capabilities })
      .from(pcDevices).where(eq(pcDevices.clerkUserId, userId)).orderBy(desc(pcDevices.lastSeenAt)).limit(PC_PROBE_LIMIT))
      .map((row) => ({ ...row, grants: (row.grants ?? {}) as PcGrants, capabilities: row.capabilities ?? [] })),
  call: callPc,
});

/**
 * Which of the user's PCs a goal can use right now. The worker can't see the API's sockets, so each
 * PC is asked (`info`, which answers while paused) through the link, as every later call will be.
 */
export async function findPcDevice(userId: string, deps: PcDeps = realPcDeps()): Promise<{ deviceId: string } | { error: string }> {
  const rows = await deps.devices(userId);
  const reach = new Map<string, PcReach>();
  await Promise.all(rows.map(async (row) => {
    try {
      await deps.call(userId, row.id, "info", {}, PC_PROBE_TIMEOUT_MS);
      reach.set(row.id, "online");
    } catch (error) {
      reach.set(row.id, (error as { code?: unknown })?.code === "PC_PAUSED" ? "paused" : "offline");
    }
  }));
  return choosePcDevice(rows, reach);
}

/** The user's PC as the goal's Desktop, with the mate's session started; a PcDesktopError says why not. */
export async function ensurePcDesktop(userId: string, goalId: string, mateName: string, deps: PcDeps = realPcDeps()): Promise<Desktop> {
  const found = await findPcDevice(userId, deps);
  if ("error" in found) throw new PcDesktopError(found.error);
  return connectPcDesktop({
    deviceId: found.deviceId,
    goalId,
    mateName,
    call: (method, params, timeoutMs) => deps.call(userId, found.deviceId, method, params, timeoutMs),
  });
}

export async function computerAvailableFor(userId: string) {
  return computerConfigured() && canUseComputer(await userPlan(userId));
}
