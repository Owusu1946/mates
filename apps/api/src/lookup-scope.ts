import { actionTier } from "./action-policy.js";

/** Facts captured from executed reads. Unknown identity and completeness must remain unknown. */
export type LookupScope = {
  id: string;
  toolkit: string;
  checkedAt: string;
  account?: string;
  container?: string;
  query?: string;
  start?: string;
  end?: string;
  timezone?: string;
  limit?: number;
  coverage: "limited" | "unverified";
  outcome: "returned" | "empty" | "unavailable" | "unconfirmed";
};
type LookupTool = { tool_slug?: string; arguments?: Record<string, unknown> };
const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const text = (value: unknown) => typeof value === "string" && value.trim() ? value.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 240) : undefined;

function failed(value: unknown, depth = 0): boolean {
  const item = object(value);
  if (!item || depth > 6) return false;
  return item.success === false || item.successful === false || Boolean(item.error)
    || [item.status, item.status_code, item.statusCode].some(v => typeof v === "number" && v >= 400)
    || [item.response, item.response_data, item.data].some(v => failed(v, depth + 1));
}

/** Read only recognised provider envelopes; a nested empty attendee/attachment list is not an empty lookup. */
function resultFacts(value: unknown, depth = 0): { records?: unknown[]; more: boolean; remote: boolean } {
  if (Array.isArray(value)) return { records: value, more: false, remote: false };
  const item = object(value);
  if (!item || depth > 6) return { more: false, remote: false };
  const own = ["messages", "emails", "events", "items", "bookings", "places", "results", "documents", "records"].map(k => item[k]).find(Array.isArray) as unknown[] | undefined;
  const children = [item.response, item.response_data, item.data].map(v => resultFacts(v, depth + 1));
  return {
    records: own ?? children.find(c => c.records !== undefined)?.records,
    more: Boolean(item.nextPageToken || item.next_page_token || item.next_cursor || item.has_more === true || item.hasMore === true) || children.some(c => c.more),
    remote: Boolean(item.remote_file_info) || children.some(c => c.remote),
  };
}

/** Derive scope from the final, sanitised arguments sent to the provider, never model-written summaries. */
export function lookupScopes(input: {
  callId: string; tools: LookupTool[]; result?: unknown; threw?: boolean; checkedAt: string;
  accounts?: Record<string, string>;
}): LookupScope[] {
  const outer = object(input.result);
  const data = object(outer?.data);
  const results = Array.isArray(data?.results) ? data.results : Array.isArray(outer?.results) ? outer.results : undefined;
  return input.tools.flatMap((tool, index) => {
    const slug = tool.tool_slug ?? "";
    if (actionTier(slug) !== "read" || slug.startsWith("COMPOSIO_")) return [];
    const toolkit = slug.split("_")[0]!.toLowerCase();
    const args = tool.arguments ?? {};
    const result = results ? results[index] : input.tools.length === 1 ? input.result : undefined;
    const entry = object(result);
    const matched = Boolean(entry) && (!results || results.length === input.tools.length)
      && (typeof entry?.tool_slug !== "string" || entry.tool_slug === slug);
    const facts = resultFacts(result);
    const confirmed = matched && !failed(result) && (!failed(input.result) || Boolean(results))
      && Boolean(entry && ("data" in entry || "response" in entry || "response_data" in entry || entry.success === true || entry.successful === true));
    const numericLimit = [args.max_results, args.maxResults, args.maxResultsPerPage, args.limit, args.page_size, args.top, args.take].find(v => typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 10000) as number | undefined;
    const calendar = /CALENDAR|CALCOM/.test(slug);
    const mailbox = /GMAIL|OUTLOOK|EMAIL/.test(slug);
    const container = calendar
      ? args.calendar_id === "primary" || args.calendarId === "primary" ? "Primary calendar" : args.calendar_id || args.calendarId || args.calendar_ids ? "Specific calendar (name not verified)" : toolkit === "calcom" ? "Cal.com bookings" : "Calendar not specified"
      : mailbox ? "Mailbox on the connected account" : undefined;
    const date = (value: unknown) => {
      const valueText = text(value);
      return valueText && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(valueText) && Number.isFinite(Date.parse(valueText)) ? valueText : undefined;
    };
    return [{
      id: `${input.callId}:${index}`, toolkit, checkedAt: input.checkedAt,
      account: text(input.accounts?.[toolkit]), container,
      query: text(args.query ?? args.q ?? args.search ?? args.search_query ?? args.text_query),
      start: date(args.time_min ?? args.timeMin ?? args.start_date ?? args.start_time ?? args.afterStart),
      end: date(args.time_max ?? args.timeMax ?? args.end_date ?? args.end_time ?? args.beforeEnd),
      timezone: text(args.timezone ?? args.time_zone ?? args.timeZone),
      limit: numericLimit,
      coverage: numericLimit || facts.more || args.page_token || args.pageToken || args.cursor ? "limited" : "unverified",
      outcome: input.threw || matched && failed(result) || !results && failed(input.result) ? "unavailable"
        : !confirmed || facts.remote || !facts.records ? "unconfirmed"
        : facts.records.length ? "returned" : "empty",
    }];
  });
}

export function scopeForToolkit(scopes: LookupScope[], toolkit: string): LookupScope[] {
  return scopes.filter(s => s.toolkit === toolkit);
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
