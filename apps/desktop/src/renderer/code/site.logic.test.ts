import assert from "node:assert/strict";
import { test } from "node:test";
import type { Site, SiteState } from "../remote/codeSite.ts";
import { addressOf, publishLine, siteButton, typedName } from "./site.logic.ts";

const site: Site = { name: "bakery", url: "https://bakery.askorin.app", status: "live", error: null, publishedAt: "2026-12-11T10:00:00Z", publishedRunId: null, behind: false, domain: null };
const state = (patch: Partial<SiteState>): SiteState => ({ site: null, suggestions: [], publishable: true, publishes: [], ...patch });

test("the site button isn't there for what can't be published", () => {
  assert.equal(siteButton(null), null);
  assert.equal(siteButton(state({ publishable: false })), null);
  assert.deepEqual(siteButton(null, true), { label: "Site unavailable", tone: "failed" });
});

test("the site button offers to publish, then follows the site", () => {
  assert.equal(siteButton(state({}))?.label, "Publish");
  assert.equal(siteButton(state({ site: { ...site, status: "publishing" } }))?.label, "Publishing…");
  assert.equal(siteButton(state({ site }))?.label, "Live");
  assert.equal(siteButton(state({ site: { ...site, behind: true } }))?.label, "Update");
  assert.equal(siteButton(state({ site: { ...site, status: "unpublished" } }))?.label, "Publish");
});

test("a failed first publish is offered again; a failed update stays live", () => {
  assert.equal(siteButton(state({ site: { ...site, status: "failed", publishedAt: null } }))?.label, "Publish");
  assert.equal(siteButton(state({ site: { ...site, error: "The site didn’t build." } }))?.label, "Live");
});

test("a name is typed the way addresses allow", () => {
  assert.equal(typedName("Ama's Bakery  Shop"), "amas-bakery-shop");
  assert.equal(typedName("x".repeat(50)).length, 40);
  assert.equal(addressOf("https://bakery.askorin.app/"), "bakery.askorin.app");
});

test("each publish says how it went", () => {
  const ago = () => "2 min ago";
  assert.equal(publishLine({ id: "1", runId: null, status: "live", error: null, createdAt: "2026-12-11T10:00:00Z", readyAt: "2026-12-11T10:01:00Z" }, ago), "Went live · 2 min ago");
  assert.equal(publishLine({ id: "2", runId: null, status: "failed", error: "x", createdAt: "2026-12-11T10:00:00Z", readyAt: null }, ago), "Didn’t go live · 2 min ago");
});
