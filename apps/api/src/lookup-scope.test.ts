import { describe, expect, it } from "vitest";
import { lookupScopes, lookupResultState, lookupHistory } from "./lookup-scope.js";
const checkedAt = "2026-12-05T14:00:00.000Z";
const run = (slug: string, args: Record<string, unknown>, result: unknown) => lookupScopes({ callId: "call", tools: [{ tool_slug: slug, arguments: args }], result, checkedAt });

describe("executed lookup scope", () => {
  it("uses the real limited email query without claiming completeness or account identity", () => {
    const [scope] = run("GMAIL_FETCH_EMAILS", { query: "is:unread newer_than:1d", max_results: 20, user_id: "me" }, { data: { messages: [{ id: "email1" }] } });
    expect(scope).toMatchObject({ query: "is:unread newer_than:1d", limit: 20, coverage: "limited", outcome: "returned", checkedAt });
    expect(scope?.account).toBeUndefined();
  });
  it("keeps a specific calendar separate from Cal.com and hides opaque IDs", () => {
    const [scope] = run("GOOGLECALENDAR_EVENTS_LIST", { calendar_id: "opaque-calendar-id", time_min: "2026-12-05T09:00:00Z", time_max: "2026-12-05T17:00:00Z", timezone: "Africa/Accra" }, { data: { items: [] } });
    expect(scope).toMatchObject({ container: "Specific calendar (name not verified)", start: "2026-12-05T09:00:00Z", end: "2026-12-05T17:00:00Z", outcome: "empty", coverage: "unverified" });
    expect(JSON.stringify(scope)).not.toContain("opaque-calendar-id");
    expect(run("CALCOM_GET_BOOKINGS", {}, { data: { bookings: [] } })[0]?.container).toBe("Cal.com bookings");
  });
  it("distinguishes failure and remote/unpartitioned responses from verified empty", () => {
    expect(run("GMAIL_FETCH_EMAILS", {}, { successful: false, data: { messages: [] } })[0]?.outcome).toBe("unavailable");
    expect(run("GMAIL_FETCH_EMAILS", {}, { data: { remote_file_info: { path: "remote" }, messages: [] } })[0]?.outcome).toBe("unconfirmed");
    expect(run("GMAIL_FETCH_EMAILS", {}, { data: { total: 0 } })[0]?.outcome).toBe("unconfirmed");
  });
  it("does not read unrelated nested empty arrays as empty results", () => {
    expect(run("GOOGLECALENDAR_EVENTS_LIST", {}, { data: { items: [{ id: "event1", attendees: [] }] } })[0]?.outcome).toBe("returned");
  });
  it("keeps mixed successes and unavailable sources separate", () => {
    const scopes = lookupScopes({ callId: "batch", checkedAt, accounts: { gmail: "Work" }, tools: [{ tool_slug: "GMAIL_FETCH_EMAILS" }, { tool_slug: "GOOGLECALENDAR_EVENTS_LIST" }], result: { successful: false, data: { results: [
      { tool_slug: "GMAIL_FETCH_EMAILS", response: { successful: true, data: { messages: [] } } },
      { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", response: { successful: false, error: "Forbidden" } },
    ] } } });
    expect(scopes.map(s => s.outcome)).toEqual(["empty", "unavailable"]);
    expect(scopes[0]?.account).toBe("Work");
    expect(scopes[1]?.account).toBeUndefined();
  });
  it("does not attach scope to writes or mistake missing batch entries for empty lookups", () => {
    expect(run("GMAIL_SEND_EMAIL", {}, { successful: true })).toEqual([]);
    expect(lookupScopes({ callId: "batch", checkedAt, tools: [{ tool_slug: "GMAIL_FETCH_EMAILS" }, { tool_slug: "CALCOM_GET_BOOKINGS" }], result: { data: { messages: [] } } }).every(s => s.outcome === "unconfirmed")).toBe(true);
  });
});

describe("scope persistence and result state", () => {
  it("keeps a partial lookup partial even if the successful part is empty", () => {
    const scopes = [run("GMAIL_FETCH_EMAILS", {}, { data: { messages: [] } })[0]!, run("GMAIL_FETCH_EMAILS", {}, { error: "Forbidden" })[0]!];
    expect(lookupResultState(scopes)).toBe("partial");
    expect(lookupResultState([scopes[1]!])).toBe("unavailable");
  });
  it("keeps scope JSON intact on oversized results and after a resume round trip", () => {
    const scopes = run("GMAIL_FETCH_EMAILS", { max_results: 20 }, { data: { messages: [] } });
    const saved = JSON.parse(lookupHistory({ data: "x".repeat(100_000) }, scopes, ["GMAIL_FETCH_EMAILS"]));
    expect(saved.cooperLookupScopes).toEqual(scopes);
    expect(saved.resultOmitted).toBe(true);
    expect(saved.result).toBeUndefined();
    expect(lookupResultState(saved.cooperLookupScopes)).toBe("empty");
  });
});
