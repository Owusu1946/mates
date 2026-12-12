import assert from "node:assert/strict";
import { test } from "node:test";
import type { Site, SiteState } from "./site.logic.ts";
import { siteButton } from "./site.logic.ts";

const site: Site = { name: "bakery", url: "https://bakery.askorin.app", status: "live", error: null, publishedAt: "2026-12-11T10:00:00Z", publishedRunId: null, behind: false, domain: null };
const state = (patch: Partial<SiteState>): SiteState => ({ site: null, suggestions: [], publishable: true, publishes: [], ...patch });

test("the site button isn't there for what can't be published", () => {
  assert.equal(siteButton(null), null);
  assert.equal(siteButton(state({ publishable: false })), null);
  assert.deepEqual(siteButton(null, true), { label: "Site unavailable", tone: "failed" });
});

test("a failed first publish is offered again; a failed update stays live", () => {
  assert.equal(siteButton(state({ site: { ...site, status: "failed", publishedAt: null } }))?.label, "Publish");
  assert.equal(siteButton(state({ site: { ...site, error: "The site didn’t build." } }))?.label, "Live");
});
