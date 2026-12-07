export const PLAN_IDS = ["starter", "plus", "pro", "max", "none"] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export type WindowKind = "5h" | "week";

const WEEKS_PER_MONTH = 52 / 12;
const STARTER_PRICE_MICROS = 8_000_000;
const COST_SHARE = 0.4;
const STARTER_WEEKLY = Math.round((STARTER_PRICE_MICROS * COST_SHARE) / WEEKS_PER_MONTH);
const SESSION_SHARE = 0.25;

type PlanSpec = { label: string; priceMicros: number; weekly: number; session: number | null };

const SPECS: Record<PlanId, PlanSpec> = {
  starter: { label: "Starter", priceMicros: 8_000_000, weekly: STARTER_WEEKLY, session: Math.round(STARTER_WEEKLY * SESSION_SHARE) },
  plus: { label: "Plus", priceMicros: 15_000_000, weekly: STARTER_WEEKLY * 2, session: Math.round(STARTER_WEEKLY * 2 * SESSION_SHARE) },
  pro: { label: "Pro", priceMicros: 40_000_000, weekly: STARTER_WEEKLY * 6, session: Math.round(STARTER_WEEKLY * 6 * SESSION_SHARE) },
  max: { label: "Max", priceMicros: 80_000_000, weekly: STARTER_WEEKLY * 12, session: null },
  none: { label: "No plan", priceMicros: 0, weekly: 0, session: 0 },
};

const override = (name: string) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 && process.env[name] !== "" && process.env[name] !== undefined ? Math.round(value) : undefined;
};

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && (PLAN_IDS as readonly string[]).includes(value);
}

export function defaultPlan(): PlanId {
  const value = process.env.DEFAULT_PLAN;
  return isPlanId(value) ? value : "starter";
}

export function resolvePlan(stored: string | null | undefined): PlanId {
  return isPlanId(stored) ? stored : defaultPlan();
}

export function planSpec(plan: PlanId) {
  const spec = SPECS[plan];
  const key = plan.toUpperCase();
  return {
    id: plan,
    label: spec.label,
    priceMicros: override(`PLAN_${key}_PRICE_MICROS`) ?? spec.priceMicros,
    budgets: {
      week: override(`USAGE_${key}_WEEKLY_MICROS`) ?? spec.weekly,
      "5h": spec.session === null ? null : (override(`USAGE_${key}_SESSION_MICROS`) ?? spec.session),
    } as Record<WindowKind, number | null>,
  };
}

export const CODING_PLANS: readonly PlanId[] = ["pro", "max"];
export const canCode = (plan: PlanId) => CODING_PLANS.includes(plan);

export const COMPUTER_PLANS: readonly PlanId[] = ["pro", "max"];
export const canUseComputer = (plan: PlanId) => COMPUTER_PLANS.includes(plan);
export const TEXTING_PLANS: readonly PlanId[] = ["pro", "max"];
export const canText = (plan: PlanId) => TEXTING_PLANS.includes(plan);

export const WATCH_LIMITS: Record<PlanId, { active: number; fastestMinutes: number } | null> = {
  starter: null,
  plus: { active: 5, fastestMinutes: 4 * 60 },
  pro: { active: 15, fastestMinutes: 2 * 60 },
  max: { active: 40, fastestMinutes: 60 },
  none: null,
};
