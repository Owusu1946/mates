import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  accentFor, APP_LIMITS, appDocumentHeaders, appStyleWarnings, applyEdits, buildAppDocument, parseShowHtml, parseUpdateHtml, THEME_TOKENS, utf8Bytes,
} from "@muse-clone/pages";
import { getDb } from "./db/client.js";
import { pages, pageState, pageVersions } from "./db/schema.js";
import { mateOf, newSlug, ownedPage, pageCard, saveVersion, type PageRow } from "./pages.js";
import { redactSecrets } from "./redact.js";

/**
 * Live app pages: the mate writes a page of its own (HTML, CSS and JS) in the chat, and it shows
 * inline, sized to itself, talking to the app through a small bridge (packages/pages app/). It
 * lives in the same pages table as block pages, so versions, undo and sharing work the same. The
 * page itself never runs on our origin: each version is served at its own address, signed for the
 * one person and day, with a sandbox policy as a header (`appDocument`).
 */

export const pageAppsEnabled = () => process.env.PAGE_APPS_ENABLED === "true";

// ── Tools ─────────────────────────────────────────────────────────────────────────────────

const showHtmlParameters = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string", description: "What it is, in a few words: \"Tip calculator\", \"Budget planner\"" },
    html: { type: "string", description: "The whole page: one self-contained HTML file with its CSS and JS inline. At most 256 KB." },
    height: { type: "number", description: "Its height in the chat before it reports its own, 80 to 720" },
    uses: { type: "array", items: { type: "string", enum: ["state", "apps"] }, description: "\"state\" to save with window.mates.state; \"apps\" to call connected apps (name them in apps)" },
    apps: {
      type: "array",
      items: { type: "object", additionalProperties: false, properties: { app: { type: "string" }, tools: { type: "array", items: { type: "string" } } }, required: ["app", "tools"] },
      description: "The connected apps and exact tool slugs the page calls with window.mates.apps.call",
    },
  },
  required: ["title", "html"],
};

export const showHtmlTool = {
  type: "function",
  function: {
    name: "cooper_show_html",
    description: "Show a live, interactive page in the chat that you write yourself: a calculator, quiz, planner with inputs, form, game, chart you can play with, or small tool. It shows inline at once and can be opened full screen.",
    parameters: showHtmlParameters,
  },
} as const;

export const updateHtmlTool = {
  type: "function",
  function: {
    name: "cooper_update_html",
    description: "Change a live page you showed with cooper_show_html. Prefer edits: each find is text copied exactly from the current page, found once. Send html only to rewrite it.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        pageId: { type: "string" },
        edits: { type: "array", items: { type: "object", additionalProperties: false, properties: { find: { type: "string" }, replace: { type: "string" } }, required: ["find", "replace"] } },
        html: { type: "string" },
        title: { type: "string" },
        height: { type: "number" },
        uses: showHtmlParameters.properties.uses,
        apps: showHtmlParameters.properties.apps,
      },
      required: ["pageId"],
    },
  },
} as const;

export const readHtmlTool = {
  type: "function",
  function: {
    name: "cooper_read_html",
    description: "Read a live page's current HTML before changing it, so edits copy its text exactly.",
    parameters: { type: "object", additionalProperties: false, properties: { pageId: { type: "string" } }, required: ["pageId"] },
  },
} as const;

/** The live page tools, still offered once results are shown so a page built from them lands in the same reply. */
export const PAGE_APP_TOOLS: ReadonlySet<string> = new Set(["cooper_show_html", "cooper_update_html", "cooper_read_html", "cooper_save_page_data"]);

export const pageAppInstructions = `Live pages: when the user wants something to use rather than read (a calculator, converter, quiz, game, form, planner with inputs, interactive chart, small tool), write it yourself with cooper_show_html; it shows in the chat at once. Documents to read or share (a trip plan, guide, comparison) stay cooper_create_page. If the user says which, do that.
Write one self-contained HTML file: CSS and JS inline; libraries only from cdnjs.cloudflare.com, cdn.jsdelivr.net or unpkg.com with an exact version; fonts only from Google Fonts. Nothing else loads: no other images (draw with CSS or SVG, or data: URLs), no calls to other sites, no forms posting anywhere.
Design with the Mates UI kit, already in every page; don't restyle what it gives. It's iOS-standard: system font (SF), Dynamic Type, light and dark, tinted with your colour.
- Structure: <main class="m-screen"> (m-wide for dashboards); <header class="m-nav"><h1 class="m-large-title">…</h1><p>subtitle</p></header>; <section class="m-section"><h2 class="m-section-header">…</h2><ul class="m-list"><li class="m-row"><svg class="m-icon">…</svg><span class="m-row-main">Label<small>detail</small></span><span class="m-row-value">value</span></li></ul><p class="m-section-footer">…</p></section>. Rows can be <button class="m-row">.
- Pieces: m-card, m-grid, m-stack, m-hstack, m-stat (m-stat-value, m-stat-label), m-btn (+ m-btn-lg, m-btn-sm, m-btn-tinted, m-btn-gray, m-btn-plain, m-btn-destructive), m-field (<label class="m-field"><span>Label</span><input></label>), m-segmented (buttons with aria-pressed), m-switch (<input type="checkbox" class="m-switch">), m-stepper, m-slider, m-chip, m-badge, m-progress (<div class="m-progress"><i style="width:40%"></i></div>), m-empty, m-divider, m-tabbar, m-sheet (<dialog>). Text: m-title, m-title-2, m-title-3, m-headline, m-subhead, m-footnote, m-caption, m-secondary, m-positive, m-negative, m-num.
- Icons: <svg class="m-icon"><use href="#i-NAME"/></svg>, NAME one of plus, minus, x, check, chevron-right, chevron-left, chevron-down, search, trash, edit, calendar, clock, star, heart, refresh, arrow-up, arrow-down, wallet, cart, bell, info, alert, user, home, list, chart, share, copy, sliders. Never emoji as icons or bullets.
- Your own CSS only for what the kit lacks, with its tokens: --m-label, --m-label-2, --m-label-3, --m-bg, --m-surface, --m-surface-2, --m-fill, --m-fill-2, --m-separator, --m-tint, --m-green, --m-red, --m-orange, --m-blue, --m-radius, --m-font.
- Fit the page to what it is: tools, forms and calculators as grouped lists with large controls; trackers and dashboards as stats over grouped lists, charts in inline SVG with the tokens; games full-bleed with their own colours; things to read in one readable column.
- One accent (the tint); hierarchy from size, weight and space, not colour. Write empty, loading and error states in plain words. Phone width first, no sideways scroll; motion quick and calm, never bouncy.
- Never: purple, violet or blue-to-purple gradients, gradient text, frosted glass everywhere, cards inside cards, thick coloured borders down one side, a centred hero on a tool, placeholder people or lorem ipsum, decorative blobs, Inter or Poppins. Real content only: the user's, this chat's, or what you found.
- If cooper_show_html or cooper_update_html answers with designWarnings, fix them now with cooper_update_html edits in this same reply, unless the user asked for that look.
In the page: window.mates.send(text) says something in this chat as the user; window.mates.setContext(text) tells you what the page shows now; window.mates.state.get/set/keys saves (declare uses ["state"]); window.mates.shared.get/set/keys/append is data everyone with the link shares, like an RSVP list (declare "shared"); window.mates.ask(question) gets your short answer (declare "ask"); to show the user's app data (their week, a sheet), fetch it, save it with cooper_save_page_data and read it with window.mates.data.get(name), which also works once the page is shared, and set a routine to refresh it if it should stay current; window.mates.apps.call(app, tool, args) runs a connected app's read tool live after the user clicks, in the app only, never on a shared link (declare it in apps; changes go through this chat, where the user approves them); links open in the user's browser. Every figure on it comes from the user, this chat or your research, never invented.
To change a page, read it with cooper_read_html, then cooper_update_html with edits (each find copied exactly, once); send the whole html only to rewrite it. Never paste the page's code into your reply; say in a sentence what it does.
Never say you're making, building or adding a page unless you call cooper_show_html or cooper_update_html in that same reply. When a page needs the user's data (their email, calendar, a sheet), gather it and build the page in one reply: look it up, then call cooper_show_html with it, without stopping in between to say what you'll do.`;

// ── Showing and changing ─────────────────────────────────────────────────────────────────

/** A saved page, and what in it reads as default design (packages/pages app/lint.ts), for the mate to fix. */
type Shown = { pageId: string; card: ReturnType<typeof pageCard>; designWarnings: string[] } | { error: string };

/** A new app page from the mate's tool call: saved as version 1 and shown at once. */
export async function showApp(userId: string, chatId: string | null, mateId: string | null, raw: unknown): Promise<Shown> {
  const parsed = parseShowHtml(raw);
  if (!parsed.ok) return { error: parsed.error };
  const { title, html, height, uses, apps } = parsed.value;
  const clean = redactSecrets(html);
  const [row] = await getDb()
    .insert(pages)
    .values({
      clerkUserId: userId,
      chatId,
      mateId,
      kind: "other",
      title,
      slug: newSlug(),
      request: { kind: "other", topic: title, audience: null, facts: [] },
      format: "app",
      html: clean,
      uses: { uses, apps },
      height: height ?? null,
      status: "ready",
      version: 1,
    })
    .returning();
  await saveVersion(row!.id, 1, { html: clean }, null, null, 0);
  return { pageId: row!.id, card: pageCard(row!), designWarnings: appStyleWarnings(clean) };
}

/** The latest app page in this chat, for a change asked for without naming it. */
async function appInChat(userId: string, chatId: string | null, pageId: string) {
  const row = await ownedPage(userId, pageId);
  if (row?.format === "app") return row;
  if (!chatId) return null;
  const [latest] = await getDb().select().from(pages).where(and(eq(pages.clerkUserId, userId), eq(pages.chatId, chatId), eq(pages.format, "app"))).orderBy(sql`${pages.updatedAt} desc`).limit(1);
  return latest ?? null;
}

/** A change from the mate: edits applied exactly, or a new page; either way a new version. */
export async function updateApp(userId: string, chatId: string | null, raw: unknown): Promise<Shown> {
  const parsed = parseUpdateHtml(raw);
  if (!parsed.ok) return { error: parsed.error };
  const change = parsed.value;
  const row = await appInChat(userId, chatId, change.pageId);
  if (!row?.html) return { error: "I can't find that live page. Show a new one with cooper_show_html." };
  let html = row.html;
  if (change.html) html = redactSecrets(change.html);
  else if (change.edits) {
    const edited = applyEdits(row.html, change.edits);
    if (!edited.ok) return { error: `${edited.error} Read it again with cooper_read_html.` };
    html = redactSecrets(edited.value);
  }
  const version = row.version + 1;
  const summary = change.title && change.title !== row.title ? `Renamed to ${change.title}` : "Updated";
  await saveVersion(row.id, version, { html }, summary, "edit", 0);
  const [next] = await getDb()
    .update(pages)
    .set({
      html,
      version,
      summary,
      ...(change.title ? { title: change.title } : {}),
      ...(change.height ? { height: change.height } : {}),
      ...(change.uses ? { uses: { uses: change.uses, apps: change.apps ?? [] } } : {}),
      updatedAt: new Date(),
    })
    .where(eq(pages.id, row.id))
    .returning();
  return { pageId: row.id, card: pageCard(next!), designWarnings: appStyleWarnings(html) };
}

export async function readApp(userId: string, chatId: string | null, raw: unknown) {
  const pageId = typeof (raw as { pageId?: unknown })?.pageId === "string" ? (raw as { pageId: string }).pageId : "";
  const row = await appInChat(userId, chatId, pageId);
  return row?.html ? { pageId: row.id, title: row.title, version: row.version, html: row.html } : { error: "I can't find that live page." };
}

/** The latest app in a chat, and what it last told the mate it shows, for the next turn. */
export async function appContext(userId: string, chatId: string | null) {
  if (!chatId || !pageAppsEnabled()) return null;
  const [row] = await getDb()
    .select({ id: pages.id, title: pages.title, version: pages.version, context: pages.context })
    .from(pages)
    .where(and(eq(pages.clerkUserId, userId), eq(pages.chatId, chatId), eq(pages.format, "app")))
    .orderBy(sql`${pages.updatedAt} desc`)
    .limit(1);
  if (!row) return null;
  return `The latest live page in this chat (id ${row.id}, "${row.title}", version ${row.version}).${row.context ? `\nWhat it shows now, as it told you:\n${row.context}` : ""}`;
}

// ── Serving ───────────────────────────────────────────────────────────────────────────────

const DAY = 24 * 60 * 60_000;
const docKey = () => createHmac("sha256", process.env.PAGE_DOC_SECRET ?? process.env.CLERK_SECRET_KEY ?? "").update("mates-page-doc").digest();
const sign = (payload: string) => createHmac("sha256", docKey()).update(payload).digest("base64url");

/**
 * A version's address for one person: good until the end of tomorrow (UTC), and the same all day,
 * so the browser's cache of the version is used every time it's opened that day.
 */
export function signedDocPath(pageId: string, version: number, userId: string, now = Date.now()) {
  const until = (Math.floor(now / DAY) + 2) * DAY;
  const user = createHmac("sha256", docKey()).update(userId).digest("base64url").slice(0, 16);
  const token = `${until}.${user}.${sign(`${pageId}.${version}.${user}.${until}`)}`;
  return `/v1/pages/${pageId}/v/${version}/doc?t=${token}`;
}

/** Whether a token opens this version; the person is only checked to be the one it was made for. */
export function docTokenValid(pageId: string, version: number, token: string, now = Date.now()) {
  const [until, user, mac] = token.split(".");
  if (!until || !user || !mac || !/^\d{10,16}$/.test(until) || Number(until) < now) return false;
  const expected = Buffer.from(sign(`${pageId}.${version}.${user}.${until}`));
  const given = Buffer.from(mac);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Where the app's frame may sit: the desktop app, its dev server, and the shared-page site. */
const frameAncestors = () => (process.env.PAGE_FRAME_ANCESTORS ?? "mates: http://localhost:* https://pages.askorin.app").split(/\s+/).filter(Boolean);

/** A version's document, with the theme and bridge, behind the sandbox policy; null when there's no such version. */
export async function appDocument(pageId: string, version: number) {
  const [row] = await getDb()
    .select({ html: pageVersions.html, mateId: pages.mateId })
    .from(pageVersions)
    .innerJoin(pages, eq(pages.id, pageVersions.pageId))
    .where(and(eq(pageVersions.pageId, pageId), eq(pageVersions.version, version), eq(pages.format, "app")));
  if (!row?.html) return null;
  const { color } = await mateOf(row.mateId);
  const html = buildAppDocument(row.html, { accent: { light: accentFor(color, THEME_TOKENS.paper), dark: accentFor(color, THEME_TOKENS.ink) } });
  return { html, headers: appDocumentHeaders({ frameAncestors: frameAncestors(), cache: "immutable" }) };
}

/** What the app's viewer needs: the current version's signed address and how it starts. */
export function appView(row: PageRow, userId: string) {
  return { pageId: row.id, version: row.version, title: row.title, height: row.height, uses: row.uses ?? { uses: [], apps: [] }, doc: signedDocPath(row.id, row.version, userId) };
}

// ── State and context ─────────────────────────────────────────────────────────────────────

const STATE_PAGE_BYTES = 1024 * 1024;

export async function ownedApp(userId: string, pageId: string) {
  const row = await ownedPage(userId, pageId);
  return row?.format === "app" ? row : null;
}

export async function getState(userId: string, pageId: string, key: string) {
  if (!(await ownedApp(userId, pageId))) return null;
  const [row] = await getDb().select({ value: pageState.value }).from(pageState).where(and(eq(pageState.pageId, pageId), eq(pageState.key, key)));
  return { value: row?.value };
}

export async function stateKeys(userId: string, pageId: string) {
  if (!(await ownedApp(userId, pageId))) return null;
  const rows = await getDb().select({ key: pageState.key }).from(pageState).where(eq(pageState.pageId, pageId)).orderBy(pageState.key);
  return { keys: rows.map((row) => row.key) };
}

/** Saves a key (no value removes it), keeping the page within 1 MB of state. */
export async function setState(userId: string, pageId: string, key: string, value: unknown): Promise<{ ok: true } | { error: string; status: 404 | 413 }> {
  const page = await ownedApp(userId, pageId);
  if (!page || !page.uses?.uses.includes("state")) return { error: "This page doesn’t save state.", status: 404 };
  if (value === undefined || value === null) {
    await getDb().delete(pageState).where(and(eq(pageState.pageId, pageId), eq(pageState.key, key)));
    return { ok: true };
  }
  const bytes = utf8Bytes(JSON.stringify(value));
  const [used] = await getDb()
    .select({ n: sql<number>`coalesce(sum(${pageState.bytes}), 0)::int` })
    .from(pageState)
    .where(and(eq(pageState.pageId, pageId), sql`${pageState.key} <> ${key}`));
  if ((used?.n ?? 0) + bytes > STATE_PAGE_BYTES) return { error: "This page has saved as much as it can.", status: 413 };
  await getDb()
    .insert(pageState)
    .values({ pageId, key, value, bytes })
    .onConflictDoUpdate({ target: [pageState.pageId, pageState.key], set: { value, bytes, updatedAt: new Date() } });
  return { ok: true };
}

/** What the page says it shows, kept for the mate's next turn in this chat. */
export async function setContext(userId: string, pageId: string, text: string) {
  const page = await ownedApp(userId, pageId);
  if (!page) return false;
  await getDb().update(pages).set({ context: text.slice(0, APP_LIMITS.contextText) || null }).where(eq(pages.id, pageId));
  return true;
}
