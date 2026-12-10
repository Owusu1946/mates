import type { WorkflowCard } from "@expojet/api-contract";

export type LookupScope = NonNullable<WorkflowCard["lookupScopes"]>[number];

export function scopeOutcome(scopes: LookupScope[]) {
  const confirmed = scopes.some(s => s.outcome === "returned" || s.outcome === "empty");
  const missing = scopes.some(s => s.outcome === "unavailable" || s.outcome === "unconfirmed");
  if (confirmed && missing) return "partial";
  if (scopes.some(s => s.outcome === "unavailable")) return "unavailable";
  if (!scopes.length || scopes.some(s => s.outcome === "unconfirmed")) return "unconfirmed";
  return scopes.some(s => s.outcome === "returned") ? "returned" : "empty";
}

export function scopeSummary(scopes: LookupScope[]) {
  const outcome = scopeOutcome(scopes);
  if (outcome === "partial") return "Some lookups could not be verified";
  if (outcome === "unavailable") return "Source unavailable";
  if (outcome === "unconfirmed") return "Response not verified";
  const coverage = scopes.some(s => s.coverage === "limited") ? "Limited lookup" : "Search completeness not verified";
  return outcome === "empty" ? `No matches returned · ${coverage.toLowerCase()}` : coverage;
}

function dateLabel(value: string, timezone?: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date not verified";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return date.toLocaleDateString(undefined, { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
  const options = { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" } as const;
  try { return date.toLocaleString(undefined, { ...options, timeZone: timezone }); }
  catch { return date.toLocaleString(undefined, options); }
}

export function scopeRows(scope: LookupScope) {
  const rows = [{ label: "Account", value: scope.account ?? "Account not identified" }];
  if (scope.container) rows.push({ label: "Source", value: scope.container });
  if (scope.area) rows.push({ label: "Area", value: scope.area });
  if (scope.filters?.length) rows.push({ label: "Filters", value: scope.filters.join(" · ") });
  if (scope.query) rows.push({ label: "Search filter", value: scope.query });
  if (scope.start) rows.push({ label: "From", value: dateLabel(scope.start, scope.timezone) });
  if (scope.end) rows.push({ label: "Until", value: dateLabel(scope.end, scope.timezone) });
  if (!scope.start && !scope.end) rows.push({ label: "Dates", value: scope.query ? "Date range not verified separately; see search filter" : "Date range not recorded" });
  if (scope.limit) rows.push({ label: "Limit", value: `Up to ${scope.limit} records per request` });
  rows.push({ label: "Coverage", value: scope.coverage === "limited" ? "Limited; not an exhaustive search" : "Completeness not verified" });
  rows.push({ label: "Outcome", value: ({ returned: "Response returned", empty: "No matches returned", unavailable: "Source unavailable", unconfirmed: "Response not verified" })[scope.outcome] });
  rows.push({ label: "Checked", value: dateLabel(scope.checkedAt) });
  return rows;
}

export function lookupEmptyState(scopes: LookupScope[] | undefined) {
  if (!scopes?.length) return { title: "Nothing found", detail: "Try a different date range or a broader search." };
  return ({
    empty: { title: "No matches in this lookup", detail: "Other accounts, sources or dates may have different results." },
    unavailable: { title: "Couldn’t check this source", detail: "This lookup failed. It does not mean there are no matching records." },
    unconfirmed: { title: "No verified result to show", detail: "The response could not be verified. This is not a confirmed empty result." },
    partial: { title: "Some lookups are incomplete", detail: "Some responses were returned, but no verified records are displayed here. Check the scope details." },
    returned: { title: "Response received", detail: "No verified records are displayed in this card. Check the scope details." },
  })[scopeOutcome(scopes)];
}

const AUDIT_DETAILS = new Set([
  "Results from the lookups listed here. Search completeness is not verified.",
  "No matches were returned for these lookups. This does not establish that other sources have no matches.",
  "Some lookups returned a response; others could not be verified. These results are incomplete.",
  "This source could not be checked. No conclusion can be drawn about matching records.",
  "The lookup response could not be verified. This is not a confirmed empty result.",
  "From the records checked for this request.",
]);

/** Audit copy belongs in the scope panel, not as the card’s explanation. */
export function isAuditDetail(detail: string | undefined) {
  return !!detail && AUDIT_DETAILS.has(detail);
}

/** Full inspector only when there is nothing else to show. Records stay in front. */
export function shouldShowLookupScope(scopes: LookupScope[] | undefined, itemCount: number) {
  if (!scopes?.length) return false;
  return itemCount === 0;
}

/** A short warning when some lookups failed but others still returned records. */
export function lookupWarning(scopes: LookupScope[] | undefined, itemCount: number) {
  if (!scopes?.length || itemCount <= 0) return null;
  const outcome = scopeOutcome(scopes);
  if (outcome === "returned" || outcome === "empty") return null;
  return "Some of this lookup couldn’t be checked, so this may be incomplete.";
}
