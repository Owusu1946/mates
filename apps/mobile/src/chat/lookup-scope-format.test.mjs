import assert from "node:assert/strict";
import { test } from "node:test";
import { isAuditDetail, lookupEmptyState, lookupWarning, scopeRows, scopeSummary, shouldShowLookupScope } from "./lookup-scope-format.ts";

const scope = { id: "read1", toolkit: "gmail", checkedAt: "2026-12-05T14:00:00Z", coverage: "limited", outcome: "empty", query: "is:unread", limit: 20 };

test("a limited empty result never becomes an exhaustive account-wide claim", () => {
  assert.match(scopeSummary([scope]), /No matches returned.*limited/);
  assert.equal(lookupEmptyState([scope]).title, "No matches in this lookup");
  assert.deepEqual(scopeRows(scope).find(r => r.label === "Account"), { label: "Account", value: "Account not identified" });
  assert.match(scopeRows(scope).find(r => r.label === "Limit").value, /Up to 20 records per request/);
});

test("failed and unconfirmed checks have distinct messages from empty results", () => {
  assert.equal(lookupEmptyState([{ ...scope, outcome: "unavailable" }]).title, "Couldn’t check this source");
  assert.equal(lookupEmptyState([{ ...scope, outcome: "unconfirmed" }]).title, "No verified result to show");
  assert.match(scopeSummary([scope, { ...scope, id: "failed", outcome: "unavailable" }]), /could not be verified/);
});

test("scope shows the selected label and range without crashing on an unknown timezone", () => {
  const rows = scopeRows({ ...scope, account: "Work", container: "Primary calendar", start: "2026-12-05T09:00:00Z", end: "2026-12-05T17:00:00Z", timezone: "not/a/timezone" });
  assert.equal(rows.find(r => r.label === "Account").value, "Work");
  assert.ok(rows.find(r => r.label === "From").value);
  assert.equal(rows.find(r => r.label === "Source").value, "Primary calendar");
});

test("old saved cards keep their existing empty-state presentation", () => {
  assert.equal(lookupEmptyState(undefined).title, "Nothing found");
});

test("lookup scope stays hidden when results already show records", () => {
  assert.equal(shouldShowLookupScope([scope], 3), false);
  assert.equal(shouldShowLookupScope([scope], 0), true);
  assert.equal(shouldShowLookupScope(undefined, 0), false);
  assert.equal(lookupWarning([scope, { ...scope, id: "failed", outcome: "unavailable" }], 2), "Some of this lookup couldn’t be checked, so this may be incomplete.");
  assert.equal(lookupWarning([{ ...scope, outcome: "returned" }], 2), null);
  assert.equal(isAuditDetail("From the records checked for this request."), true);
  assert.equal(isAuditDetail("Three unread threads from Ama."), false);
});

test("scope shows mailbox label filters and the requested place area", () => {
  const rows = scopeRows({ ...scope, area: "Osu, Accra", filters: ["Mailbox labels: INBOX, UNREAD"] });
  assert.equal(rows.find(r => r.label === "Area").value, "Osu, Accra");
  assert.equal(rows.find(r => r.label === "Filters").value, "Mailbox labels: INBOX, UNREAD");
});


test("records keep a plain warning for failed or unverified parts of a lookup", () => {
  const returned = { ...scope, outcome: "returned" };
  for (const outcome of ["unavailable", "unconfirmed"]) {
    const scopes = [returned, { ...scope, id: "other-account", outcome }];
    assert.equal(shouldShowLookupScope(scopes, 2), false);
    assert.match(lookupWarning(scopes, 2), /incomplete/);
    assert.equal(lookupWarning(scopes, 0), null);
    assert.equal(shouldShowLookupScope(scopes, 0), true);
  }
  assert.equal(lookupWarning([returned, { ...returned, id: "second" }], 2), null);
});

test("ordinary result summaries and choice explanations are not audit copy", () => {
  for (const detail of ["Three unread threads from Ama.", "Choose which calendar to use.", "Couldn’t load the attachment."]) {
    assert.equal(isAuditDetail(detail), false);
  }
  assert.equal(isAuditDetail(undefined), false);
  assert.equal(isAuditDetail("Results from the lookups listed here. Search completeness is not verified."), true);
});
