/**
 * What a mate sends to show or change an app (cooper_show_html, cooper_update_html), checked before
 * anything is saved. A change is find/replace edits when it can be, so a small change costs a few
 * hundred tokens instead of the whole page again.
 */

export const APP_LIMITS = {
  /** The page, UTF-8 bytes. Libraries come from a CDN; data is embedded sparingly. */
  htmlBytes: 256 * 1024,
  title: 80,
  heightMin: 80,
  heightMax: 720,
  edits: 40,
  /** What setContext keeps for the mate, and what send may say. */
  contextText: 4_000,
  messageText: 4_000,
} as const;

/**
 * What a page may use. state: saved for whoever is looking (you in the app, each visitor in their
 * own browser on a shared link). shared: the same data for everyone with the link (an RSVP list, a
 * poll). ask: questions to the mate. data: snapshots the mate saved from your apps (your week's
 * calendar, a sheet), the same in the app and on a shared link. apps: your connected apps, live, in
 * the app only.
 */
export const APP_USES = ["state", "shared", "ask", "data", "apps"] as const;
export type AppUse = (typeof APP_USES)[number];
export type AppAppUse = { app: string; tools: string[] };

export type ShowHtml = { title: string; html: string; height?: number; uses: AppUse[]; apps: AppAppUse[] };
export type AppEdit = { find: string; replace: string };
export type UpdateHtml = { pageId: string; title?: string; html?: string; edits?: AppEdit[]; height?: number; uses?: AppUse[]; apps?: AppAppUse[] };
export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const encoder = new TextEncoder();
export const utf8Bytes = (text: string) => encoder.encode(text).length;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** A page given as a fragment gets a document around it, so every app is one well-formed page. */
export function wholeDocument(html: string): string {
  const trimmed = html.trim();
  if (/^<!doctype html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)) return trimmed;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${trimmed}</body></html>`;
}

function checkHtml(html: unknown): Parsed<string> {
  if (typeof html !== "string" || !html.trim()) return { ok: false, error: "html: the page is empty." };
  const bytes = utf8Bytes(html);
  if (bytes > APP_LIMITS.htmlBytes) return { ok: false, error: `html: ${bytes} bytes is over the ${APP_LIMITS.htmlBytes}-byte limit; load libraries from a CDN and embed less data.` };
  return { ok: true, value: wholeDocument(html) };
}

function checkTitle(title: unknown): Parsed<string> {
  const value = typeof title === "string" ? oneLine(title) : "";
  return value && value.length <= APP_LIMITS.title ? { ok: true, value } : { ok: false, error: `title: 1 to ${APP_LIMITS.title} characters on one line.` };
}

function checkUses(uses: unknown, apps: unknown): Parsed<{ uses: AppUse[]; apps: AppAppUse[] }> {
  const list = uses === undefined || uses === null ? [] : uses;
  if (!Array.isArray(list) || list.some((use) => !APP_USES.includes(use as AppUse))) return { ok: false, error: `uses: any of ${APP_USES.join(", ")}.` };
  const named = apps === undefined || apps === null ? [] : apps;
  if (!Array.isArray(named) || named.length > 5) return { ok: false, error: "apps: at most 5." };
  const parsed: AppAppUse[] = [];
  for (const entry of named) {
    if (!record(entry) || typeof entry.app !== "string" || !/^[a-z0-9_]{2,60}$/.test(entry.app) || !Array.isArray(entry.tools)) return { ok: false, error: "apps: each is {app, tools} with the app's slug." };
    const tools = entry.tools.filter((tool): tool is string => typeof tool === "string" && /^[A-Z0-9_]{3,100}$/.test(tool));
    if (!tools.length || tools.length > 20) return { ok: false, error: `apps: ${entry.app} needs 1 to 20 tool slugs.` };
    parsed.push({ app: entry.app, tools });
  }
  const set = [...new Set(list as AppUse[])];
  if (parsed.length && !set.includes("apps")) set.push("apps");
  if (set.includes("apps") && !parsed.length) return { ok: false, error: "apps: name the apps and tools the page calls, or leave out \"apps\"." };
  return { ok: true, value: { uses: set, apps: parsed } };
}

const height = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(APP_LIMITS.heightMax, Math.max(APP_LIMITS.heightMin, value))) : undefined;

export function parseShowHtml(input: unknown): Parsed<ShowHtml> {
  if (!record(input)) return { ok: false, error: "Send {title, html}." };
  const title = checkTitle(input.title);
  if (!title.ok) return title;
  const html = checkHtml(input.html);
  if (!html.ok) return html;
  const uses = checkUses(input.uses, input.apps);
  if (!uses.ok) return uses;
  const shown = height(input.height);
  return { ok: true, value: { title: title.value, html: html.value, ...(shown ? { height: shown } : {}), ...uses.value } };
}

export function parseUpdateHtml(input: unknown): Parsed<UpdateHtml> {
  if (!record(input) || typeof input.pageId !== "string" || !input.pageId) return { ok: false, error: "pageId: the page to change." };
  const out: UpdateHtml = { pageId: input.pageId };
  if (input.title !== undefined && input.title !== null) {
    const title = checkTitle(input.title);
    if (!title.ok) return title;
    out.title = title.value;
  }
  if (input.html !== undefined && input.html !== null) {
    const html = checkHtml(input.html);
    if (!html.ok) return html;
    out.html = html.value;
  }
  if (input.edits !== undefined && input.edits !== null) {
    if (out.html) return { ok: false, error: "Send html or edits, not both." };
    if (!Array.isArray(input.edits) || !input.edits.length || input.edits.length > APP_LIMITS.edits) return { ok: false, error: `edits: 1 to ${APP_LIMITS.edits}.` };
    const edits: AppEdit[] = [];
    for (const edit of input.edits) {
      if (!record(edit) || typeof edit.find !== "string" || !edit.find || typeof edit.replace !== "string") return { ok: false, error: "edits: each is {find, replace} with text copied exactly from the page." };
      edits.push({ find: edit.find, replace: edit.replace });
    }
    out.edits = edits;
  }
  if (input.uses !== undefined || input.apps !== undefined) {
    const uses = checkUses(input.uses, input.apps);
    if (!uses.ok) return uses;
    out.uses = uses.value.uses;
    out.apps = uses.value.apps;
  }
  const shown = height(input.height);
  if (shown) out.height = shown;
  if (!out.html && !out.edits && !out.title && !out.uses && !out.height) return { ok: false, error: "Nothing to change: send edits, html, title, height or uses." };
  return { ok: true, value: out };
}

/**
 * Applies edits in order, each on the text the one before left. Each `find` must be there exactly
 * once, so an edit can't land in the wrong place; the first that doesn't says which and why, and
 * nothing is changed.
 */
export function applyEdits(html: string, edits: AppEdit[]): Parsed<string> {
  let text = html;
  for (const [index, edit] of edits.entries()) {
    const at = text.indexOf(edit.find);
    if (at === -1) return { ok: false, error: `edits[${index}]: the text to find isn't in the page; copy it exactly from the current version.` };
    if (text.indexOf(edit.find, at + 1) !== -1) return { ok: false, error: `edits[${index}]: the text to find is in the page more than once; include more around it.` };
    text = text.slice(0, at) + edit.replace + text.slice(at + edit.find.length);
  }
  const bytes = utf8Bytes(text);
  if (bytes > APP_LIMITS.htmlBytes) return { ok: false, error: `The edited page is ${bytes} bytes, over the ${APP_LIMITS.htmlBytes}-byte limit.` };
  return { ok: true, value: text };
}

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'" };

/** The words a person sees on the page, for the personal-data check before sharing. */
export function visibleText(html: string): string {
  return html
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]!)
    .replace(/\s+/g, " ")
    .trim();
}
