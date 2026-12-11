import assert from "node:assert/strict";
import { test } from "node:test";
import { doneHeadline, planRows, withoutOwnZone, receiptControls, receiptStatus } from "./plan-rows.ts";

const action = (id, over = {}) => ({ id, title: "Created an event", kind: "app", app: "Google Calendar", details: [], status: "done", ...over });
const event = (id, when) => action(id, { details: [{ label: "When", value: when }] });

test("a page shows its own name, with what was done underneath", () => {
  const [row] = planRows([action("a", { title: "Create notion page", app: "Notion", details: [{ label: "Title", value: "Frontend Development Study Plan — Kenneth" }] })], { group: true });
  assert.equal(row.primary, "Frontend Development Study Plan — Kenneth");
  assert.equal(row.secondary, "Create notion page");
});

test("repeated events fold into one row with their days and shared time", () => {
  const rows = planRows(
    [
      action("p", { title: "Create notion page", app: "Notion", details: [{ label: "Title", value: "Plan" }] }),
      event("e1", "Mon 16 Nov, 19:00–20:00 (Africa/Accra)"),
      event("e2", "Wed 18 Nov, 19:00–20:00 (Africa/Accra)"),
      event("e3", "Fri 20 Nov, 19:00–20:00 (Africa/Accra)"),
    ],
    { group: true, zone: "Africa/Accra" },
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[1].actions.length, 3);
  assert.equal(rows[1].primary, "Created 3 events");
  assert.equal(rows[1].secondary, "Mon 16, Wed 18, Fri 20 Nov · 19:00–20:00");
});

test("nothing is grouped while reviewing, or when outcomes differ", () => {
  const events = [event("e1", "Mon 16 Nov, 19:00–20:00"), event("e2", "Wed 18 Nov, 19:00–20:00")];
  assert.equal(planRows(events, { group: false }).length, 2);
  assert.equal(planRows([events[0], { ...events[1], status: "failed" }], { group: true }).length, 2);
});

test("the timezone stays when it isn't the person's own", () => {
  assert.equal(withoutOwnZone("Mon 16 Nov, 19:00–20:00 (Africa/Accra)", "Africa/Accra"), "Mon 16 Nov, 19:00–20:00");
  assert.equal(withoutOwnZone("Mon 16 Nov, 19:00–20:00 (Europe/London)", "Africa/Accra"), "Mon 16 Nov, 19:00–20:00 (Europe/London)");
});

test("the headline counts what got done", () => {
  assert.equal(doneHeadline([action("a"), action("b")]), "2 actions completed");
  assert.equal(doneHeadline([action("a"), action("b", { status: "failed" })]), "1 action completed · 1 not confirmed");
  assert.equal(doneHeadline([action("a")]), "1 action completed");
});

test("failed and unconfirmed receipts cannot expose success controls", () => {
  const done = action("a", { links: [{ label: "Open", url: "https://example.test/event" }], undo: { kind: "app", id: "undo", expiresAt: "2030-12-07T09:00:00Z" } });
  assert.equal(receiptControls(done, 0).undoable, true);
  assert.deepEqual(receiptControls({ ...done, verification: "unconfirmed" }, 0), { links: [], undoable: false });
  assert.equal(receiptStatus({ ...done, verification: "unconfirmed" }), "Not confirmed");
  assert.equal(doneHeadline([{ ...done, verification: "unconfirmed" }]), "No actions completed · 1 not confirmed");
});
test("Undo expires and unsafe links are omitted without hiding supported links", () => {
  const done = action("a", { links: [{ label: "Open", url: "https://example.test/event" }, { label: "Unsafe", url: "javascript:bad" }], undo: { kind: "app", id: "undo", expiresAt: "2030-12-07T09:00:00Z" } });
  assert.equal(receiptControls(done, Date.parse("2030-12-08T00:00:00Z")).undoable, false);
  assert.equal(receiptControls(done, 0).links.length, 1);
  assert.equal(receiptControls({ ...done, undo: { ...done.undo, expiresAt: "invalid" } }, 0).undoable, false);
});
test("requested details retain their qualifier and all-skipped work has no success headline", () => {
  assert.equal(planRows([action("a", { details: [{ label: "Requested time", value: "Tomorrow at 9" }] })], { group: false })[0].secondary, "Requested time: Tomorrow at 9");
  assert.equal(doneHeadline([action("a", { status: "skipped" })]), "No actions completed · 1 skipped");
});
