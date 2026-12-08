/**
 * Wording for what your mates may do without asking ("Always allow" on an approval card), as the
 * phone's Permissions screen says it (apps/mobile/app/(app)/permissions.tsx).
 */

/** One grant from GET /v1/permissions (apps/api/src/permissions.ts listGrants). */
export type Grant = { id: string; category: string; toolkit: string; target: string; createdAt: string; lastUsedAt: string | null };

const VERB: Record<string, string> = { send: "Send messages", share: "Share and invite", delete: "Delete", change: "Make changes", draft: "Write drafts" };

export const grantVerb = (grant: Grant) => VERB[grant.category] ?? "Act";

/** The app's own name when it's known, else its slug with a capital. */
export const grantAppName = (toolkit: string, known?: string) => known ?? toolkit.charAt(0).toUpperCase() + toolkit.slice(1);

/** "Send messages to kwesi@example.com in Gmail". */
export const grantTitle = (grant: Grant, appName: string) => `${grantVerb(grant)}${grant.target ? ` to ${grant.target}` : ""} in ${appName}`;

export function grantUsed(lastUsedAt: string | null, now: number): string {
  if (!lastUsedAt) return "Not used yet";
  const at = new Date(lastUsedAt).getTime();
  const days = Math.floor((now - at) / 86_400_000);
  if (days <= 0) return "Used today";
  if (days === 1) return "Used yesterday";
  if (days < 30) return `Used ${days} days ago`;
  return `Used ${new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}
