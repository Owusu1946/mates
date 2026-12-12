import { describe, expect, it } from "vitest";
import { lookupScopes, lookupResultState, lookupHistory, scopeForToolkit, lookupCardPresentation } from "./lookup-scope.js";
import { providerOutcomes } from "./provider-recovery.js";
const checkedAt = "2026-12-05T14:00:00.000Z";
function observedScopes(input: Omit<Parameters<typeof lookupScopes>[0], "outcomes"> & { result: unknown }) {
  const { result, ...request } = input;
  return lookupScopes({ ...request, outcomes: providerOutcomes(input.tools.map(tool => tool.tool_slug ?? ""), result) });
}
const run = (slug: string, args: Record<string, unknown>, result: unknown) => observedScopes({ callId: "call", tools: [{ tool_slug: slug, arguments: args }], result, checkedAt });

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
    const scopes = observedScopes({ callId: "batch", checkedAt, accounts: { gmail: "Work" }, tools: [{ tool_slug: "GMAIL_FETCH_EMAILS" }, { tool_slug: "GOOGLECALENDAR_EVENTS_LIST" }], result: { successful: false, data: { results: [
      { tool_slug: "GMAIL_FETCH_EMAILS", response: { successful: true, data: { messages: [] } } },
      { tool_slug: "GOOGLECALENDAR_EVENTS_LIST", response: { successful: false, error: "Forbidden" } },
    ] } } });
    expect(scopes.map(s => s.outcome)).toEqual(["empty", "unavailable"]);
    expect(scopes[0]?.account).toBe("Work");
    expect(scopes[1]?.account).toBeUndefined();
  });
  it("does not attach scope to writes or mistake missing batch entries for empty lookups", () => {
    expect(run("GMAIL_SEND_EMAIL", {}, { successful: true })).toEqual([]);
    expect(observedScopes({ callId: "batch", checkedAt, tools: [{ tool_slug: "GMAIL_FETCH_EMAILS" }, { tool_slug: "CALCOM_GET_BOOKINGS" }], result: { data: { messages: [] } } }).every(s => s.outcome === "unconfirmed")).toBe(true);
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

describe("scope boundary cases", () => {
  it("retains known mailbox filters while hiding opaque custom-label IDs", () => {
    const [scope] = run("GMAIL_FETCH_EMAILS", { label_ids: ["INBOX", "UNREAD", "Label_opaque123"] }, { data: { messages: [] } });
    expect(scope?.filters).toEqual(["Mailbox labels: INBOX, UNREAD", "Custom mailbox labels (names not verified)"]);
    expect(JSON.stringify(scope)).not.toContain("Label_opaque123");
  });
  it("retains a requested place area without exposing raw location coordinates", () => {
    expect(run("GOOGLEMAPS_TEXT_SEARCH", { query: "coffee", location: "Osu, Accra" }, { data: { results: [] } })[0]?.area).toBe("Osu, Accra");
    expect(JSON.stringify(run("GOOGLEMAPS_TEXT_SEARCH", { location: "5.56,-0.18" }, { data: { results: [] } }))).not.toContain("5.56,-0.18");
  });
  it("does not turn a mismatched result or an invalid date into verified scope", () => {
    const scopes = observedScopes({ callId: "batch", checkedAt, tools: [{ tool_slug: "GMAIL_FETCH_EMAILS" }, { tool_slug: "CALCOM_GET_BOOKINGS" }], result: { data: { results: [
      { tool_slug: "CALCOM_GET_BOOKINGS", error: "Forbidden" }, { tool_slug: "GMAIL_FETCH_EMAILS", data: { messages: [] } },
    ] } } });
    expect(scopes.every(s => s.outcome === "unconfirmed")).toBe(true);
    expect(run("GOOGLECALENDAR_EVENTS_LIST", { time_min: "2026-02-31" }, { data: { items: [] } })[0]?.start).toBeUndefined();
  });
  it("supports an array in a recognised data envelope without reading an event's empty children", () => {
    expect(run("CALCOM_GET_BOOKINGS", {}, { data: [{ id: "booking1", attendees: [] }] })[0]?.outcome).toBe("returned");
    expect(run("GOOGLECALENDAR_EVENTS_LIST", { calendar_ids: ["opaque1", "opaque2"] }, { data: { items: [] } })[0]?.container).toBe("2 selected calendars (names not verified)");
  });
});

describe("resolved retry scope", () => {
  it("replaces the same failed request but preserves different accounts, queries and pages", () => {
    const observe = (callId: string, sessionId: string, args: Record<string, unknown>, result: unknown) => observedScopes({ callId, sessionId, checkedAt, tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: args }], result });
    const failed = observe("first", "work", { query: "is:unread", max_results: 20 }, { error: "timeout" });
    const success = observe("retry", "work", { max_results: 20, query: "is:unread" }, { data: { messages: [] } });
    const personal = observe("personal", "personal", { query: "is:unread", max_results: 20 }, { error: "Forbidden" });
    const page = observe("page", "work", { query: "is:unread", max_results: 20, page_token: "private-page-token" }, { data: { messages: [] } });
    expect(lookupResultState(scopeForToolkit([...failed, ...success], "gmail"))).toBe("empty");
    expect(scopeForToolkit([...failed, ...success, ...personal, ...page], "gmail")).toHaveLength(3);
    expect(JSON.stringify(page)).not.toContain("private-page-token");
  });
});

describe("older-client presentation", () => {
  it("uses an error step rather than an empty-results card when a source was not checked", () => {
    expect(lookupCardPresentation(run("GMAIL_FETCH_EMAILS", {}, { error: "Forbidden" }), 0)).toMatchObject({ kind: "step", phase: "error" });
    expect(lookupCardPresentation(run("GMAIL_FETCH_EMAILS", {}, { data: { messages: [] } }), 0)).toMatchObject({ kind: "results", phase: "done" });
  });
});
