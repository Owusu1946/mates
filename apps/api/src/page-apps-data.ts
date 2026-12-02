import { and, eq, sql } from "drizzle-orm";
import { describePersonal, findPersonalIn, utf8Bytes } from "@muse-clone/pages";
import { actionTier } from "./action-policy.js";
import { appTool } from "./app-tools.js";
import { getDb } from "./db/client.js";
import { pages, pageSnapshots } from "./db/schema.js";
import { ownedApp } from "./page-apps.js";
import type { PageRow } from "./pages.js";

/**
 * A live page and your apps. Two ways, kept apart on purpose:
 * - Snapshots (window.mates.data): data the mate fetched from your apps and saved for the page by
 *   name, refreshed by a routine. A shared page shows only these, so visitors never reach your apps.
 *   Saving to a page that's already shared runs the personal-data check first.
 * - Live calls (window.mates.apps.call): a tool of a connected app, run as you, in the app only,
 *   after you click in the page (the host's word), only for tools the page declared, and only ones
 *   that read. Anything that changes something goes through the chat, where you approve it.
 */

const SNAPSHOT_BYTES = 256 * 1024;
const PAGE_SNAPSHOT_BYTES = 1024 * 1024;
const SNAPSHOTS_PER_PAGE = 20;
const NAME = /^[a-z0-9_-]{1,60}$/i;

// ── Snapshots ─────────────────────────────────────────────────────────────────────────────

export const savePageDataTool = {
  type: "function",
  function: {
    name: "cooper_save_page_data",
    description: "Save data you fetched from the user's apps for a live page to show with window.mates.data.get(name), replacing what's saved under that name. To keep it current, set a routine that fetches it again and calls this.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        pageId: { type: "string" },
        name: { type: "string", description: "A plain name the page reads it by: \"week\", \"budget_rows\"" },
        data: { type: "string", description: "The data as JSON: only what the page shows, never tokens, passwords or account numbers. At most 256 KB." },
        confirmedPublic: { type: "boolean", description: "Only when the page is shared and the user has said in this chat that this data may be public" },
      },
      required: ["pageId", "name", "data"],
    },
  },
} as const;

/** Every string in some JSON, for the personal-data check. */
export function stringsIn(value: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 12) return out;
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsIn(item, out, depth + 1);
  else if (value && typeof value === "object") for (const item of Object.values(value)) stringsIn(item, out, depth + 1);
  return out;
}

async function pageFor(userId: string, chatId: string | null, pageId: string) {
  const row = await ownedApp(userId, pageId);
  if (row) return row;
  if (!chatId) return null;
  const [latest] = await getDb().select().from(pages).where(and(eq(pages.clerkUserId, userId), eq(pages.chatId, chatId), eq(pages.format, "app"))).orderBy(sql`${pages.updatedAt} desc`).limit(1);
  return latest ?? null;
}

/** The mate's save: checked, sized, and on a shared page, checked for personal details first. */
export async function savePageData(userId: string, chatId: string | null, raw: unknown): Promise<{ saved: string; pageId: string } | { error: string }> {
  const input = (raw ?? {}) as { pageId?: unknown; name?: unknown; data?: unknown; confirmedPublic?: unknown };
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!NAME.test(name)) return { error: "name: 1 to 60 letters, digits, - or _." };
  let data: unknown;
  try {
    data = typeof input.data === "string" ? JSON.parse(input.data) : input.data;
  } catch {
    return { error: "data: must be JSON." };
  }
  if (data === undefined || data === null) return { error: "data: send what the page should show." };
  const bytes = utf8Bytes(JSON.stringify(data));
  if (bytes > SNAPSHOT_BYTES) return { error: `data: ${bytes} bytes is over 256 KB; save only what the page shows.` };
  const page = await pageFor(userId, chatId, typeof input.pageId === "string" ? input.pageId : "");
  if (!page) return { error: "I can't find that live page." };
  if (page.visibility === "link" && input.confirmedPublic !== true) {
    const findings = findPersonalIn(stringsIn(data));
    if (findings.length) return { error: `This page is shared by link, and this data shows ${describePersonal(findings)}. Ask the user whether that may be public; save it with confirmedPublic only if they say yes, or leave those details out.` };
  }
  const [others] = await getDb()
    .select({ bytes: sql<number>`coalesce(sum(${pageSnapshots.bytes}), 0)::int`, count: sql<number>`count(*)::int` })
    .from(pageSnapshots)
    .where(and(eq(pageSnapshots.pageId, page.id), sql`${pageSnapshots.name} <> ${name}`));
  if ((others?.count ?? 0) >= SNAPSHOTS_PER_PAGE) return { error: `A page keeps at most ${SNAPSHOTS_PER_PAGE} snapshots; reuse a name.` };
  if ((others?.bytes ?? 0) + bytes > PAGE_SNAPSHOT_BYTES) return { error: "This page keeps at most 1 MB of snapshots." };
  await getDb()
    .insert(pageSnapshots)
    .values({ pageId: page.id, name, data, bytes })
    .onConflictDoUpdate({ target: [pageSnapshots.pageId, pageSnapshots.name], set: { data, bytes, updatedAt: new Date() } });
  // A page that reads snapshots says so, so its bridge answers it.
  const uses = page.uses ?? { uses: [], apps: [] };
  if (!uses.uses.includes("data")) await getDb().update(pages).set({ uses: { ...uses, uses: [...uses.uses, "data"] } }).where(eq(pages.id, page.id));
  return { saved: name, pageId: page.id };
}

export async function pageData(page: PageRow, name: string) {
  if (!NAME.test(name)) return { value: undefined };
  const [row] = await getDb().select({ data: pageSnapshots.data, updatedAt: pageSnapshots.updatedAt }).from(pageSnapshots).where(and(eq(pageSnapshots.pageId, page.id), eq(pageSnapshots.name, name)));
  return { value: row?.data, updatedAt: row?.updatedAt.toISOString() ?? null };
}

/** The words in a page's snapshots, for the check before sharing it. */
export async function snapshotTexts(pageId: string) {
  const rows = await getDb().select({ data: pageSnapshots.data }).from(pageSnapshots).where(eq(pageSnapshots.pageId, pageId));
  return rows.flatMap((row) => stringsIn(row.data));
}

// ── Live calls ────────────────────────────────────────────────────────────────────────────

/** What a page may run: a tool it declared, of that app, that only reads. */
export function appCallAllowed(page: Pick<PageRow, "uses">, app: string, tool: string): string | null {
  const declared = page.uses?.apps.find((entry) => entry.app === app);
  if (!declared?.tools.includes(tool)) return `This page didn’t ask to use ${tool} in ${app}.`;
  if (!tool.toLowerCase().startsWith(`${app}_`)) return `${tool} isn’t a ${app} tool.`;
  if (actionTier(tool) !== "read") return "A page can read from your apps, not change them. Ask your mate in the chat for that, where you approve it.";
  return null;
}

const RESULT_CHARS = 200_000;

/** Runs a declared read tool as the page's owner; the answer is cut down if it's very large. */
export async function callAppForPage(userId: string, pageId: string, app: string, tool: string, args: Record<string, unknown>) {
  const page = await ownedApp(userId, pageId);
  if (!page) return { error: "Live page not found", status: 404 as const };
  const refused = appCallAllowed(page, app, tool);
  if (refused) return { error: refused, status: 403 as const };
  try {
    const result = await appTool(userId, tool, args);
    const text = JSON.stringify(result);
    return text.length > RESULT_CHARS ? { result: { truncated: true, text: text.slice(0, RESULT_CHARS) } } : { result };
  } catch {
    return { error: `${app} didn’t answer. Check it’s connected in Settings → Apps.`, status: 502 as const };
  }
}
