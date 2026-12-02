import { and, eq, lt } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { pageDrafts } from "./db/schema.js";

/**
 * A live page as the mate writes it, so the chat can draw it before it's done. One row per page
 * being written, overwritten as it grows and deleted once the page is saved: nothing piles up, and
 * no partial page goes into the run's history. Only its owner can read it, and it's only ever
 * shown without scripts.
 */

/** A string field from tool arguments that are still being written: what's there so far, unescaped. */
export function partialField(args: string, field: string): string | null {
  const start = new RegExp(`"${field}"\\s*:\\s*"`).exec(args);
  if (!start) return null;
  let out = "";
  for (let at = start.index + start[0].length; at < args.length; at++) {
    const char = args[at]!;
    if (char === '"') return out;
    if (char !== "\\") {
      out += char;
      continue;
    }
    const next = args[at + 1];
    if (next === undefined) return out; // An escape cut off at the end: wait for the rest.
    if (next === "u") {
      const hex = args.slice(at + 2, at + 6);
      if (!/^[0-9a-f]{4}$/i.test(hex)) return out;
      out += String.fromCharCode(parseInt(hex, 16));
      at += 5;
      continue;
    }
    out += ({ n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" } as Record<string, string>)[next] ?? next;
    at += 1;
  }
  return out;
}

const STALE_MS = 60 * 60_000;
let lastSweep = 0;

/** Writes what's there so far; the first write makes the row. Old drafts (a run that died) are let go now and then. */
export async function saveDraft(id: string, userId: string, title: string, html: string) {
  await getDb()
    .insert(pageDrafts)
    .values({ id, clerkUserId: userId, title, html })
    .onConflictDoUpdate({ target: pageDrafts.id, set: { title, html, updatedAt: new Date() } });
  if (Date.now() - lastSweep > 10 * 60_000) {
    lastSweep = Date.now();
    await getDb().delete(pageDrafts).where(lt(pageDrafts.updatedAt, new Date(Date.now() - STALE_MS))).catch(() => undefined);
  }
}

export async function readDraft(userId: string, id: string) {
  const [row] = await getDb().select({ title: pageDrafts.title, html: pageDrafts.html, updatedAt: pageDrafts.updatedAt }).from(pageDrafts).where(and(eq(pageDrafts.id, id), eq(pageDrafts.clerkUserId, userId)));
  return row ? { title: row.title, html: row.html, updatedAt: row.updatedAt.toISOString() } : null;
}

export const dropDraft = (id: string) => getDb().delete(pageDrafts).where(eq(pageDrafts.id, id)).then(() => undefined, () => undefined);
