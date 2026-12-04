import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteCheckedAt, ridePresentation } from "./ride-presentation.ts";

const quote = (name, amount = 30) => ({ provider: name, name, price: { amount, currency: "GHS" } });
const base = { provider: "Sail", service: "passenger", mode: "best", from: "Osu", to: "Airport", country: "gh", fetchedAt: "2026-12-04T12:00:00Z", note: "Estimates" };

test("hiding unpriced quotes keeps each provider link attached to its original quote", () => {
  const data = { ...base, rides: [{ provider: "a", name: "a", price: null }, quote("b"), quote("c", 0)], handoffs: [{ url: "a" }, { url: "b" }, { url: "c" }] };
  const view = ridePresentation(data);
  assert.deepEqual(view.rides.map(({ option, handoff }) => [option.name, handoff.url]), [["b", "b"], ["c", "c"]]);
  assert.equal(view.noResults, false);
});

test("failed, partial, and completed empty results have different explanations", () => {
  const empty = ridePresentation({ ...base, rides: [], transit: [] });
  const failed = ridePresentation({ ...base, rides: [], transit: [], transitStatus: "failed" });
  const partial = ridePresentation({ ...base, mode: "transit", transit: [], transitComplete: false });
  assert.match(empty.emptyMessage, /No priced/);
  assert.match(failed.emptyMessage, /couldn't be fully checked/);
  assert.match(partial.emptyMessage, /Only partial/);
  assert.equal(failed.failed, true);
});

test("a failed transit lookup leaves good rides visible and offers a specific explanation", () => {
  const view = ridePresentation({ ...base, status: "partial", rides: [quote("Uber")], transitStatus: "failed" });
  assert.equal(view.rides.length, 1);
  assert.deepEqual(view.notices, ["Public transport couldn't be checked."]);
});

test("branch-level partial status remains visible even without a top-level status", () => {
  const view = ridePresentation({ ...base, mode: "rides", rides: [quote("Uber")], ridesStatus: "partial" });
  assert.equal(view.partial, true);
  assert.deepEqual(view.notices, ["Some results couldn't be loaded. Showing the quotes returned."]);
});

test("delivery results never expose passenger links or public transport", () => {
  const view = ridePresentation({ ...base, service: "delivery", rides: [quote("Courier")], handoffs: [{ url: "passenger-link" }], transit: [{ fare: 5, currency: "GHS", steps: [] }] });
  assert.equal(view.title, "Delivery quotes");
  assert.equal(view.rides[0].handoff, null);
  assert.deepEqual(view.routes, []);
});

test("saved cards from before service and status fields were added still render", () => {
  const { service, ...legacy } = base;
  const view = ridePresentation({ ...legacy, rides: [quote("Uber")] });
  assert.equal(view.title, "Travel options");
  assert.equal(view.rides.length, 1);
  assert.equal(view.failed, false);
  assert.equal(view.partial, false);
});

test("transit-only cards ignore unrelated rides and reject invalid fares", () => {
  const route = { fare: 5, currency: "GHS", steps: [] };
  const view = ridePresentation({ ...base, mode: "transit", rides: [quote("Uber")], ridesStatus: "failed", transit: [route, structuredClone(route), { ...route, fare: -1 }, { ...route, fare: NaN }] });
  assert.deepEqual(view.rides, []);
  assert.deepEqual(view.routes, [route]);
  assert.equal(view.failed, false);
});

test("the checked-at label uses the recorded timestamp and handles missing time", () => {
  assert.equal(quoteCheckedAt("bad"), "Check time unavailable");
  assert.equal(quoteCheckedAt(base.fetchedAt), `Checked ${new Date(base.fetchedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`);
});
