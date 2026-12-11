import { npmName } from "@muse-clone/code-templates";

/**
 * Site names: the first part of `<name>.askorin.app`. Published sites share the domain with our
 * own apps, so names our apps use, or might, can't be taken; and our apps never set cookies for
 * the whole domain (a site's own JavaScript could read them).
 */

export const SITES_DOMAIN = () => process.env.SITES_DOMAIN ?? "askorin.app";
export const siteHost = (name: string) => `${name}.${SITES_DOMAIN()}`;
export const siteUrl = (name: string) => `https://${siteHost(name)}`;

const MIN = 3;
const MAX = 40;

/** Ours, now or later: never a site's. */
export const RESERVED_NAMES = new Set([
  "www", "api", "app", "apps", "agents", "pages", "site", "sites", "clerk", "accounts", "account", "mail", "email", "smtp", "admin",
  "status", "docs", "help", "support", "blog", "cdn", "static", "assets", "auth", "login", "signin", "signup", "dashboard",
  "mates", "mate", "askorin", "orin", "dev", "staging", "preview", "test", "beta", "download", "downloads", "billing", "pay",
  "files", "media", "img", "images", "ws", "socket", "webhooks", "hooks", "ns1", "ns2", "mx", "ftp", "vercel",
]);

export type NameCheck = { name: string } | { error: string };

/** A name as typed, made plain and checked; the error says what to change. */
export function siteName(raw: string): NameCheck {
  const typed = raw.trim().toLowerCase();
  const suffix = `.${SITES_DOMAIN()}`;
  const name = typed.endsWith(suffix) ? typed.slice(0, -suffix.length) : typed;
  if (name.length < MIN) return { error: `Use at least ${MIN} characters.` };
  if (name.length > MAX) return { error: `Use at most ${MAX} characters.` };
  if (!/^[a-z0-9-]+$/.test(name)) return { error: "Use only letters, numbers and dashes." };
  if (name.startsWith("-") || name.endsWith("-") || name.includes("--")) return { error: "Dashes go between words." };
  if (RESERVED_NAMES.has(name)) return { error: `${name} is kept for Mates. Try another.` };
  return { name };
}

/** Names to suggest for a project, best first, all valid; the caller keeps the free ones. */
export function nameCandidates(projectName: string): string[] {
  const words = npmName(projectName).slice(0, MAX - 4).replace(/-+$/, "");
  const base = words.length >= MIN ? words : `${words}-site`.replace(/^-/, "");
  const shorter = base.split("-").slice(0, 2).join("-");
  const all = [base, shorter, `${shorter}-site`, `${shorter}-online`, ...[2, 3, 4, 5].map((n) => `${base}-${n}`)];
  return [...new Set(all)].filter((name) => "name" in siteName(name));
}

export const PUBLISH_DAILY_LIMIT = () => Number(process.env.SITE_PUBLISH_DAILY_LIMIT ?? 10);

/**
 * Whether the project changed since its site was published: by commit, or, for a snapshot
 * without one, by when it was taken.
 */
export function siteBehind(site: { status: string; publishedAt: Date | null; publishedCommit: string | null }, snapshot: { commit: string | null; createdAt: Date } | null) {
  if (site.status === "unpublished" || !site.publishedAt || !snapshot) return false;
  return snapshot.commit ? snapshot.commit !== site.publishedCommit : snapshot.createdAt > site.publishedAt;
}

/** What to say when a deployment ended without going live. */
export function buildFailure(deployment: { readyState: string; errorMessage?: string | null }) {
  if (deployment.readyState === "ERROR") return `The site didn’t build${deployment.errorMessage ? `: ${deployment.errorMessage.trim().replace(/\.$/, "")}.` : "."} Ask your mate to fix the build, then publish again.`;
  if (deployment.readyState === "CANCELED") return "The build was stopped. Publish again when you’re ready.";
  return "The build took too long. Try publishing again.";
}

/** Second-level names registries sell under a country (bakery.com.gh): their domain is three labels. */
const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "edu", "ac", "ltd", "plc", "biz", "info", "sch"]);

/** The part someone bought, e.g. bakerygh.com for shop.bakerygh.com, or bakery.com.gh. */
export function registeredDomain(domain: string) {
  const labels = domain.split(".");
  const three = labels.length >= 3 && labels.at(-1)!.length === 2 && SECOND_LEVEL.has(labels.at(-2)!);
  return labels.slice(three ? -3 : -2).join(".");
}

/** Your own domain as typed (with or without https:// or a path), made plain and checked. */
export function customDomain(raw: string): { domain: string } | { error: string } {
  const domain = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return { error: "That doesn’t look like a domain. Type it like bakerygh.com." };
  if (domain === SITES_DOMAIN() || domain.endsWith(`.${SITES_DOMAIN()}`)) return { error: `Addresses on ${SITES_DOMAIN()} come from the site’s name. Use a domain you own.` };
  if (domain.endsWith(".vercel.app")) return { error: "Use a domain you own, like bakerygh.com." };
  return { domain };
}

export type DnsRecord = { type: "A" | "CNAME" | "TXT"; host: string; value: string };

/** A record's host as registrars ask for it: relative to the bought domain, "@" for the domain itself. */
const hostOf = (name: string, bought: string) => (name === bought ? "@" : name.slice(0, -(bought.length + 1)));

/**
 * The records to set at the registrar, from what Vercel recommends: A records for the domain
 * itself, a CNAME for anything under it, www's CNAME when the domain has www pointed at it, and
 * any ownership check Vercel asks for.
 */
export function dnsRecords(
  domain: string,
  config: { recommendedIPv4?: { rank: number; value: string[] }[]; recommendedCNAME?: { rank: number; value: string }[] },
  verification: { type: string; domain: string; value: string }[] = [],
  withWww = false,
): DnsRecord[] {
  const bought = registeredDomain(domain);
  const best = <T extends { rank: number }>(list: T[] | undefined) => [...(list ?? [])].sort((a, b) => a.rank - b.rank)[0];
  const cname = (best(config.recommendedCNAME)?.value ?? "cname.vercel-dns.com.").replace(/\.?$/, ".");
  const records: DnsRecord[] =
    domain === bought
      ? (best(config.recommendedIPv4)?.value ?? ["76.76.21.21"]).map((ip) => ({ type: "A" as const, host: "@", value: ip }))
      : [{ type: "CNAME", host: hostOf(domain, bought), value: cname }];
  if (withWww) records.push({ type: "CNAME", host: hostOf(`www.${domain}`, bought), value: cname });
  for (const check of verification) if (check.type === "TXT") records.push({ type: "TXT", host: hostOf(check.domain, bought), value: check.value });
  return records;
}
