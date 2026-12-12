import { createHash } from "node:crypto";
import { actionTier } from "./action-policy.js";
import type { ProviderOutcome } from "./provider-recovery.js";
import type { LookupScope } from "@muse-clone/client-core";
export type { LookupScope } from "@muse-clone/client-core";

type LookupTool = { tool_slug?: string; arguments?: Record<string, unknown> };
const text = (value: unknown, limit = 240) => {
  if (typeof value !== "string" || !value.trim()) return;
  const clean = value.replace(/[\u0000-\u001f]/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit)}… [truncated]` : clean;
};

/** Derive scope from the final, sanitised arguments sent to the provider, never model-written summaries. */
export function lookupScopes(input: {
  callId: string; tools: LookupTool[]; outcomes: ProviderOutcome[]; checkedAt: string;
  accounts?: Record<string, string>; sessionId?: string;
}): LookupScope[] {
  return input.tools.flatMap((tool, index) => {
    const slug = tool.tool_slug ?? "";
    if (actionTier(slug) !== "read" || slug.startsWith("COMPOSIO_")) return [];
    const toolkit = slug.split("_")[0]!.toLowerCase();
    const args = tool.arguments ?? {};
    const outcome = input.outcomes[index];
    const confirmed = outcome?.status === "confirmed" && outcome.slug === slug && outcome.index === index;
    const facts = confirmed ? outcome.lookup : undefined;
    const numericLimit = [args.max_results, args.maxResults, args.maxResultsPerPage, args.limit, args.page_size, args.top, args.take].find(v => typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 10000) as number | undefined;
    const calendar = /CALENDAR|CALCOM/.test(slug);
    const mailbox = /GMAIL|OUTLOOK|EMAIL/.test(slug);
    const container = calendar
      ? Array.isArray(args.calendar_ids) ? `${args.calendar_ids.length} selected calendars (names not verified)` : args.calendar_id === "primary" || args.calendarId === "primary" ? "Primary calendar" : args.calendar_id || args.calendarId || args.calendar_ids ? "Specific calendar (name not verified)" : toolkit === "calcom" ? /BOOKING/.test(slug) ? "Cal.com bookings" : "Cal.com" : "Calendar identity not verified"
      : mailbox ? (() => {
        const target = text(args.user_id ?? args.userId ?? args.mailbox_id);
        return target === "me" ? "Mailbox on the connected account"
          : target && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target) ? `Requested mailbox: ${target}`
          : target ? "Specific mailbox (identity not verified)" : "Mailbox identity not verified";
      })() : undefined;
    const date = (value: unknown) => {
      const valueText = text(value);
      if (!valueText || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(valueText) || !Number.isFinite(Date.parse(valueText))) return;
      const day = new Date(`${valueText.slice(0, 10)}T00:00:00Z`);
      return day.toISOString().slice(0, 10) === valueText.slice(0, 10) ? valueText : undefined;
    };
    const filters: string[] = [];
    const labels = args.label_ids ?? args.labelIds;
    if (mailbox && Array.isArray(labels)) {
      const known = labels.filter((label): label is string => typeof label === "string" && /^(INBOX|UNREAD|STARRED|IMPORTANT|SENT|DRAFT|SPAM|TRASH|CATEGORY_(PERSONAL|SOCIAL|PROMOTIONS|UPDATES|FORUMS))$/.test(label));
      if (known.length) filters.push(`Mailbox labels: ${known.join(", ")}`);
      if (known.length < labels.length) filters.push("Custom mailbox labels (names not verified)");
    }
    if (typeof args.showDeleted === "boolean") filters.push(args.showDeleted ? "Deleted entries included" : "Deleted entries excluded");
    if (toolkit === "calcom" && typeof args.status === "string" && /^(upcoming|past|cancelled|unconfirmed|recurring)$/.test(args.status)) filters.push(`Booking status: ${args.status}`);
    const location = args.location ?? args.location_name ?? args.region;
    const area = /MAPS|PLACES/.test(slug) && location ? typeof location === "string" && !/^-?[\d.]+\s*,\s*-?[\d.]+$|^place_id:|^ChIJ/.test(location)
      ? text(location) : "Selected location (coordinates or identity not displayed)" : undefined;
    return [{
      id: `${input.callId}:${index}`, toolkit, checkedAt: input.checkedAt,
      requestKey: lookupRequestKey(slug, args, input.sessionId ?? ""),
      account: text(input.accounts?.[toolkit]), container,
      ...(filters.length ? { filters } : {}), ...(area ? { area } : {}),
      query: text(args.query ?? args.q ?? args.search ?? args.search_query ?? args.text_query, 4000),
      start: date(args.time_min ?? args.timeMin ?? args.start_date ?? args.start_time ?? args.afterStart),
      end: date(args.time_max ?? args.timeMax ?? args.end_date ?? args.end_time ?? args.beforeEnd),
      timezone: text(args.timezone ?? args.time_zone ?? args.timeZone),
      limit: numericLimit,
      coverage: numericLimit || facts?.more || args.page_token || args.pageToken || args.cursor ? "limited" : "unverified",
      outcome: outcome?.status === "failed" ? "unavailable"
        : !facts || facts.remote || !facts.records ? "unconfirmed"
        : facts.records.length ? "returned" : "empty",
    }];
  });
}

function lookupRequestKey(slug: string, args: unknown, sessionId: string) {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => [key, canonical(nested)])) : value;
  return createHash("sha256").update(JSON.stringify([sessionId, slug, canonical(args)])).digest("hex");
}

/** A later attempt replaces the same request, while different accounts, filters and pages stay separate. */
export function scopeForToolkit(scopes: LookupScope[], toolkit: string): LookupScope[] {
  const latest = new Map<string, LookupScope>();
  for (const scope of scopes) if (scope.toolkit === toolkit) latest.set(scope.requestKey ?? scope.id, scope);
  return [...latest.values()];
}

export function lookupResultState(scopes: LookupScope[]): "partial" | LookupScope["outcome"] {
  const returned = scopes.some(s => s.outcome === "returned" || s.outcome === "empty");
  const missing = scopes.some(s => s.outcome === "unavailable" || s.outcome === "unconfirmed");
  if (returned && missing) return "partial";
  if (scopes.some(s => s.outcome === "unavailable")) return "unavailable";
  if (scopes.some(s => s.outcome === "unconfirmed") || !scopes.length) return "unconfirmed";
  return scopes.some(s => s.outcome === "returned") ? "returned" : "empty";
}

export const lookupResultCopy = {
  returned: "Results from the lookups listed here. Search completeness is not verified.",
  empty: "No matches were returned for these lookups. This does not establish that other sources have no matches.",
  partial: "Some lookups returned a response; others could not be verified. These results are incomplete.",
  unavailable: "This source could not be checked. No conclusion can be drawn about matching records.",
  unconfirmed: "The lookup response could not be verified. This is not a confirmed empty result.",
};

/** Keep scope JSON valid even when the provider envelope exceeds the model-history budget. */
export function lookupHistory(result: unknown, scopes: LookupScope[], slugs: string[]) {
  const serialised = JSON.stringify(result);
  return JSON.stringify({
    ...(serialised.length <= 80_000 ? { result } : { resultOmitted: true, note: "The raw provider response was too large for tool history. Scope is retained; omitted data must not be invented." }),
    ...(slugs.length ? { cooperTools: slugs } : {}),
    cooperLookupScopes: scopes,
  });
}

/** Old clients must never render an unavailable lookup as their generic empty-results card. */
export function lookupCardPresentation(scopes: LookupScope[], itemCount: number) {
  const state = lookupResultState(scopes);
  if (!itemCount && scopes.length && state !== "empty") return {
    kind: "step" as const, phase: "error" as const,
    detail: state === "returned" ? "A response was returned, but no verified records are displayed here." : lookupResultCopy[state],
  };
  return { kind: "results" as const, phase: "done" as const, detail: lookupResultCopy[state] };
}
