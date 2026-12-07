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


export type Computer = typeof computers.$inferSelect;
export type ComputerGoal = typeof computerGoals.$inferSelect;

export const IDLE_STOP_MS = 5 * 60_000;
export const MAX_ON_MS = Number(process.env.COMPUTER_MAX_ON_MS) > 0 ? Number(process.env.COMPUTER_MAX_ON_MS) : 60 * 60_000;
export const AFTER_GOAL_MS = 2 * 60_000;
export const afterGoalActivity = (now: number) => new Date(now - (IDLE_STOP_MS - AFTER_GOAL_MS));
const CHARGE_EVERY_MS = 60_000;
export const WATCHING_MS = 10_000;
const STOPPING_WAIT_MS = 90_000;
export const START_STALE_MS = 90_000;
const PROVIDER_CHECK_MS = 60_000;
export const LIVE_GOAL: ComputerGoalStatus[] = ["running", "waiting"];

export type ProviderName = "daytona" | "e2b";
export const activeProviderName = (): ProviderName => (process.env.COMPUTER_PROVIDER === "daytona" ? "daytona" : "e2b");

export const computerConfigured = () => desktopProviders[activeProviderName()].configured();
export const computerAvailable = (plan: PlanId) => computerConfigured() && canUseComputer(plan);


export type ComputerStore = {
  byUser(userId: string): Promise<Computer | null>;
  create(userId: string): Promise<Computer>;
  update(id: string, values: Partial<Computer>, expect?: Partial<Pick<Computer, "state" | "controller">>): Promise<Computer | null>;
  liveGoal(computerId: string): Promise<ComputerGoal | null>;
  updateGoal(id: string, values: Partial<ComputerGoal>, expect?: Partial<Pick<ComputerGoal, "status" | "waitingFor">>): Promise<ComputerGoal | null>;
  idleSince(before: Date, onBefore: Date): Promise<Computer[]>;
  running(): Promise<Computer[]>;
};

export type DesktopProvider = {
  create(userId: string): Promise<{ providerId: string; snapshot: string }>;
  start(providerId: string): Promise<Desktop>;
  attach(providerId: string): Promise<Desktop>;
  stop(providerId: string): Promise<void>;
  liveUrl(providerId: string, viewOnly: boolean): Promise<{ url: string; token: string; expiresAt: number }>;
  expireLiveUrl(providerId: string, token: string): Promise<void>;
  state(providerId: string): Promise<string | undefined>;
  keepAlive(providerId: string): Promise<void>;
  isGone(error: unknown): boolean;
  delete(providerId: string): Promise<void>;
  error(error: unknown): string;
  configured(): boolean;
};

export type ComputerDeps = {
  store: ComputerStore; providers: Record<ProviderName, DesktopProvider>; active: ProviderName; record: typeof recordUsage; now(): number;
  usageLeft?(userId: string): Promise<boolean>;
};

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

export function errorDetail(error: unknown) {
  if (!(error instanceof Error)) return { message: String(error).slice(0, 300) };
  return { name: error.constructor.name, status: (error as { statusCode?: number }).statusCode, message: error.message.slice(0, 300) };
}


const inFlight = new Map<string, Promise<{ computer: Computer; desktop: Desktop }>>();

export function ensureComputer(userId: string, deps = realComputerDeps()): Promise<{ computer: Computer; desktop: Desktop }> {
  const running = inFlight.get(userId);
  if (running) return running;
  const work = bringUp(userId, deps).finally(() => inFlight.delete(userId));
  inFlight.set(userId, work);
  return work;
}

async function bringUp(userId: string, deps: ComputerDeps): Promise<{ computer: Computer; desktop: Desktop }> {
  let row = (await deps.store.byUser(userId)) ?? (await deps.store.create(userId));
  const deadline = deps.now() + STOPPING_WAIT_MS;
  while (row.state === "stopping" && deps.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    row = (await deps.store.byUser(userId))!;
  }
  try {
    if (row.state !== "on") row = (await deps.store.update(row.id, { state: "starting", error: null }))!;
    if (row.providerId && row.provider !== deps.active) row = await moveDesktop(row, deps);
    let desktop: Desktop;
    try {
      if (!row.providerId) row = await createDesktop(row, deps);
      desktop = await providerOf(row, deps).start(row.providerId!);
    } catch (error) {
      if (!row.providerId || !providerOf(row, deps).isGone(error)) throw error;
      row = await createDesktop(row, deps);
      desktop = await providerOf(row, deps).start(row.providerId!);
    }
    const now = new Date(deps.now());
    row = (await deps.store.update(row.id, { state: "on", onSince: row.onSince ?? now, lastActiveAt: now, error: null }))!;
    return { computer: row, desktop };
  } catch (error) {
    const message = providerOf(row, deps).error(error);
    console.error("computer_start_failed", { id: row.id, provider: row.provider, error: errorDetail(error) });
    await deps.store.update(row.id, { state: "error", error: message });
    throw new ComputerError(message);
  }
}

async function createDesktop(row: Computer, deps: ComputerDeps) {
  const created = await deps.providers[deps.active].create(row.clerkUserId);
  return (await deps.store.update(row.id, { provider: deps.active, providerId: created.providerId, snapshot: created.snapshot, onSince: null }))!;
}

async function moveDesktop(row: Computer, deps: ComputerDeps) {
  const old = providerOf(row, deps);
  try {
    await old.delete(row.providerId!);
  } catch {
    console.warn("computer_move_delete_failed", { id: row.id, from: row.provider });
  }
  return (await deps.store.update(row.id, { provider: deps.active, providerId: null, snapshot: null }))!;
}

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
  await deps.store.update(claimed.id, stopped
    ? { state: "off", onSince: null, chargedUntil: null, controller: "mate", error: null }
    : { state: "error", onSince: null, chargedUntil: null, controller: "mate", error: "The computer didn't stop cleanly; it will stop on its own." });
}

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


const liveUrls = new Map<string, { url: string; token: string; expiresAt: number }>();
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

async function liveUrlFor(computer: Computer, viewOnly: boolean, deps: ComputerDeps) {
  if (computer.state !== "on" || !computer.providerId) return null;
  if (viewOnly && liveUrls.has(cacheKey(computer.providerId, false))) await dropLiveUrls(computer, deps, "control");
  const key = cacheKey(computer.providerId, viewOnly);
  const cached = liveUrls.get(key);
  if (cached && cached.expiresAt - deps.now() > 60_000) return cached.url;
  const fresh = await providerOf(computer, deps).liveUrl(computer.providerId, viewOnly);
  liveUrls.set(key, fresh);
  return fresh.url;
}

const controllerOf = (computer: Computer, goal: ComputerGoal | null): Computer["controller"] => (goal ? computer.controller : "user");

export async function keepComputerAlive(computer: Computer, deps = realComputerDeps()) {
  if (computer.state === "on" && computer.providerId) await providerOf(computer, deps).keepAlive(computer.providerId);
}

const lastProviderCheck = new Map<string, number>();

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
    await stopComputer(computer, deps);
    if (state === "gone") return (await deps.store.update(computer.id, { providerId: null, snapshot: null, state: "off", error: null })) ?? computer;
    return (await deps.store.byUser(computer.clerkUserId)) ?? computer;
  } catch {
    return computer;
  }
}

export type ComputerView = {
  state: Computer["state"];
  controller: Computer["controller"];
  liveUrl: string | null;
  error: string | null;
  since: string;
  setup: boolean;
  goal: {
    id: string; goal: string; status: ComputerGoal["status"]; waitingFor: ComputerGoal["waitingFor"]; question: string | null;
    mateId: string | null; step: string | null; chatId: string | null;
  } | null;
};

export async function computerView(userId: string, deps = realComputerDeps(), options: { watching?: boolean } = {}): Promise<ComputerView> {
  let computer = await deps.store.byUser(userId);
  if (!computer) return { state: "off", controller: "user", liveUrl: null, error: null, since: new Date(deps.now()).toISOString(), setup: true, goal: null };
  if (options.watching) computer = (await deps.store.update(computer.id, { lastViewedAt: new Date(deps.now()) })) ?? computer;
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

export async function takeOver(userId: string, deps = realComputerDeps()) {
  const computer = await deps.store.byUser(userId);
  if (!computer || computer.state !== "on") throw new ComputerError("The computer is off. Turn it on first.");
  await deps.store.update(computer.id, { controller: "user", lastActiveAt: new Date(deps.now()) }, { controller: "mate" });
  const goal = await deps.store.liveGoal(computer.id);
  if (goal?.status === "running") await deps.store.updateGoal(goal.id, { status: "waiting", waitingFor: "user_control", question: null }, { status: "running" });
  return computerView(userId, deps, { watching: true });
}

export async function handBack(userId: string, deps = realComputerDeps()) {
  const computer = await deps.store.byUser(userId);
  if (!computer) throw new ComputerError("There's no computer yet.");
  const goal = await deps.store.liveGoal(computer.id);
  if (!goal) return computerView(userId, deps, { watching: true });
  const claimed = await deps.store.update(computer.id, { controller: "mate", lastActiveAt: new Date(deps.now()) }, { controller: "user" });
  if (claimed) await dropLiveUrls(claimed, deps, "control");
  if (goal.waitingFor === "user_control") await deps.store.updateGoal(goal.id, { status: "running", waitingFor: null, reply: "handback" }, { waitingFor: "user_control" });
  return computerView(userId, deps, { watching: true });
}

export const INPUT_KEYS = ["Enter", "Tab", "Backspace", "Escape", "Up", "Down", "Left", "Right"] as const;

export async function computerInput(userId: string, input: { text?: string; key?: (typeof INPUT_KEYS)[number] }, deps = realComputerDeps()) {
  const computer = await deps.store.byUser(userId);
  if (!computer || computer.state !== "on" || !computer.providerId) throw new ComputerError("The computer is off.");
  if (controllerOf(computer, await deps.store.liveGoal(computer.id)) !== "user") throw new ComputerError("Take over the computer before typing.");
  const desktop = await providerOf(computer, deps).attach(computer.providerId);
  if (input.text) await desktop.type(input.text);
  if (input.key) await desktop.press(input.key.toLowerCase());
  await deps.store.update(computer.id, { lastActiveAt: new Date(deps.now()) });
}

export async function stopFromApp(userId: string, deps = realComputerDeps()) {
  const computer = await deps.store.byUser(userId);
  if (!computer) return computerView(userId, deps);
  const goal = await deps.store.liveGoal(computer.id);
  if (goal) await deps.store.updateGoal(goal.id, { cancelRequested: true });
  if (computer.state === "starting") {
    const running = inFlight.get(userId);
    if (running) void running.then(({ computer: on }) => stopComputer(on, deps)).catch(() => undefined);
    else await deps.store.update(computer.id, { state: "off", error: null });
  } else {
    await stopComputer(computer, deps);
  }
  return computerView(userId, deps);
}

export async function deleteComputerFor(userId: string) {
  const computer = await dbComputerStore.byUser(userId);
  if (!computer?.providerId) return;
  const provider = desktopProviders[computer.provider as ProviderName];
  if (provider?.configured()) await provider.delete(computer.providerId);
}



export type PcCandidate = { id: string; paused: boolean; grants: PcGrants; capabilities: string[] };
export type PcReach = "online" | "offline" | "paused";

export const PC_NOT_CONNECTED = "Your PC isn't connected. Open Mates on your PC and sign in.";
export const PC_PAUSED = "Your PC is paused. Resume it in Mates on your PC.";
export const PC_NO_SCREEN = "Your PC hasn't allowed screen use. Turn on See the screen in Mates on your PC.";
export const PC_NO_DRIVER = "Mates on your PC can't use its screen yet (Windows only for now, on the latest app).";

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
