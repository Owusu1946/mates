import type { SitePublish, SiteState } from "../remote/codeSite.ts";

/**
 * What the run header's site button says, and how names are typed: pure, so the desktop's rules
 * are tested apart from its screens.
 */

export type SiteButton = { label: "Publish" | "Publishing…" | "Live" | "Update"; tone: "plain" | "busy" | "live" | "update" };

/** Null when the project can't be published (a mobile app, an API, a folder on this computer). */
export function siteButton(state: SiteState | null): SiteButton | null {
  if (!state?.publishable && !state?.site) return null;
  const site = state.site;
  if (!site || site.status === "unpublished" || (site.status === "failed" && !site.publishedAt)) return { label: "Publish", tone: "plain" };
  if (site.status === "publishing") return { label: "Publishing…", tone: "busy" };
  return site.behind ? { label: "Update", tone: "update" } : { label: "Live", tone: "live" };
}

/** An address without its scheme, as people say it. */
export const addressOf = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

/** A name as it's typed into the address: lowercase, spaces as dashes, nothing a name can't have. */
export function typedName(raw: string) {
  return raw.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-{2,}/g, "-").slice(0, 40);
}

/** One line of the publish history. */
export function publishLine(publish: SitePublish, timeAgo: (at: number) => string) {
  const when = timeAgo(new Date(publish.readyAt ?? publish.createdAt).getTime());
  if (publish.status === "building") return "Building now";
  if (publish.status === "failed") return `Didn’t go live · ${when}`;
  return `Went live · ${when}`;
}
