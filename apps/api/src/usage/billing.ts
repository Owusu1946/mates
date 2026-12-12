import { timingSafeEqual } from "node:crypto";
import { getDb } from "../db/client.js";
import { planPeriods } from "../db/schema.js";
import { grant, revoke } from "./grants.js";
import { planSpec, type PlanId } from "./plans.js";

export const upgradeUrl = () => process.env.UPGRADE_URL ?? "https://agents.askorin.app/#pricing";

export async function setPlan(
  userId: string,
  plan: PlanId,
  options: { source?: "manual" | "revenuecat"; period?: { startsAt?: Date; endsAt?: Date; grossMicros?: number; storeFeeMicros?: number; externalId?: string } } = {},
) {
  const source = options.source ?? "manual";
  if (source === "manual") await (plan === "none" ? revoke(userId, "manual") : grant(userId, "manual", plan));
  if (!options.period || plan === "none") return;
  await recordPeriod(userId, plan, source, options.period);
}

export async function recordPeriod(userId: string, plan: PlanId, source: "manual" | "revenuecat", period: { startsAt?: Date; endsAt?: Date; grossMicros?: number; storeFeeMicros?: number; externalId?: string }) {
  const db = getDb();
  const startsAt = period.startsAt ?? new Date();
  const endsAt = period.endsAt ?? new Date(new Date(startsAt).setUTCMonth(startsAt.getUTCMonth() + 1));
  await db
    .insert(planPeriods)
    .values({
      clerkUserId: userId,
      plan,
      startsAt,
      endsAt,
      grossMicros: period.grossMicros ?? planSpec(plan).priceMicros,
      storeFeeMicros: period.storeFeeMicros ?? 0,
      source,
      externalId: period.externalId ?? null,
    })
    .onConflictDoNothing();
}

export function adminAuthorized(header: string | undefined) {
  const key = process.env.ADMIN_API_KEY;
  if (!key || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}
