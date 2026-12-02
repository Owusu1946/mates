import type { Rect } from "./ScreenContext.logic.ts";

/**
 * The front window's text, as the system's accessibility reads it (ScreenText.ts): its visible
 * text, what you've selected, the page's address, and its controls with where they are. Sent in
 * "Screen details.json" next to the pictures, so the mate quotes exactly and can point at a real
 * control (`e12`) rather than guess from pixels.
 */

export type ScreenItem = { role: string; name: string; value: string; rect: Rect };
export type ScreenRead = { text: string | null; selected: string | null; partial: boolean; items: ScreenItem[] };
export type ScreenElement = { id: string; role: string; name: string; value?: string; rect: Rect };

/** How much of the window's text rides along. */
export const TEXT_MAX_CHARS = 8_000;
export const SELECTED_MAX_CHARS = 2_000;

/** The reader's answer, with each control's place turned into the screen's points; null when unreadable. */
export function parseRead(line: string | null, toPoints: (rect: Rect) => Rect = (rect) => rect): ScreenRead | null {
  if (!line) return null;
  let value: { text?: unknown; selected?: unknown; partial?: unknown; items?: unknown };
  try {
    value = JSON.parse(line) as typeof value;
  } catch {
    return null;
  }
  if (!Array.isArray(value.items)) return null;
  const items = value.items.flatMap((item): ScreenItem[] => {
    if (!Array.isArray(item) || item.length < 7) return [];
    const [role, name, text, x, y, width, height] = item as unknown[];
    if (typeof role !== "string" || typeof name !== "string" || typeof text !== "string") return [];
    if (![x, y, width, height].every((n) => typeof n === "number" && Number.isFinite(n)) || (width as number) <= 0 || (height as number) <= 0) return [];
    return [{ role: role.toLowerCase().replace(/^ax/, ""), name: name.trim(), value: text.trim(), rect: toPoints({ x: x as number, y: y as number, width: width as number, height: height as number }) }];
  });
  return {
    text: typeof value.text === "string" ? value.text : null,
    selected: typeof value.selected === "string" ? value.selected : null,
    partial: value.partial === true,
    items,
  };
}

/**
 * Text as a person would read it: placeholder characters gone, words spelled out one letter per
 * line joined back up, and runs of blank lines and spaces collapsed.
 */
export function cleanText(text: string, max = TEXT_MAX_CHARS): string {
  const lines = text.replace(/￼/g, "").replace(/\r/g, "").split("\n").map((line) => line.replace(/[ \t ]+/g, " "));
  const joined: string[] = [];
  let letters = "";
  for (const raw of lines) {
    // One letter a line, a space after the last of each word.
    if (raw.trim().length === 1) {
      letters += raw.trim() + (raw.endsWith(" ") ? " " : "");
      continue;
    }
    const line = raw.trimEnd();
    if (letters) joined.push(letters.trim());
    letters = "";
    joined.push(line);
  }
  if (letters) joined.push(letters.trim());
  const cleaned = joined.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return cleaned.length > max ? `${cleaned.slice(0, max)}\n[more not shown]` : cleaned;
}

/** A field whose value is never sent, whatever the app says about it. */
const SECRET_FIELD = /pass(word|code|phrase)|\bpin\b|\bcvv|\bcvc|security code|card number|\bssn\b|social security|one-time code|\botp\b/i;

/** The page's address: a browser's document says it, or failing that its address bar. */
export function pageUrl(items: readonly ScreenItem[]): string | null {
  const web = /^https?:\/\/\S+$/i;
  const document = items.find((item) => (item.role === "document" || item.role === "webarea") && web.test(item.value));
  if (document) return document.value;
  const bar = items.find((item) => item.role === "edit" && /address|location|url/i.test(item.name) && item.value);
  if (!bar) return null;
  const typed = bar.value.trim();
  return web.test(typed) ? typed : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(typed) ? `https://${typed}` : null;
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * The window's controls you could point at: inside the window, with a name or value, in reading
 * order, numbered `e1`, `e2`… Places are from the display's top left, like the window's.
 */
export function screenElements(items: readonly ScreenItem[], window: Rect, display: Rect, max = 300): ScreenElement[] {
  const seen = new Set<string>();
  const kept: ScreenElement[] = [];
  for (const item of items) {
    // A few pixels across is a placeholder, not something you'd see.
    if (!overlaps(item.rect, window) || item.rect.width < 4 || item.rect.height < 4) continue;
    const secret = SECRET_FIELD.test(item.name);
    const value = secret || item.value === item.name || item.role === "document" || item.role === "webarea" ? "" : item.value.slice(0, 200);
    if (!item.name && !value) continue;
    const rect = { x: Math.round(item.rect.x - display.x), y: Math.round(item.rect.y - display.y), width: Math.round(item.rect.width), height: Math.round(item.rect.height) };
    // The same label in the same place twice (a link and the text inside it) is one thing to point at.
    const key = `${item.name}|${rect.x}|${rect.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({ id: "", role: item.role, name: item.name, ...(value ? { value } : {}), rect });
    if (kept.length >= max) break;
  }
  kept.sort((a, b) => (Math.abs(a.rect.y - b.rect.y) < 8 ? a.rect.x - b.rect.x : a.rect.y - b.rect.y));
  return kept.map((element, index) => ({ ...element, id: `e${index + 1}` }));
}

/** One control as a line the mate reads: `e3 button "Save" at 1210,88 64x28`. */
export const elementLine = (element: ScreenElement) =>
  `${element.id} ${element.role} ${JSON.stringify(element.name)}${element.value ? ` = ${JSON.stringify(element.value)}` : ""} at ${element.rect.x},${element.rect.y} ${element.rect.width}x${element.rect.height}`;

/** When the app has no readable text body (a Mac app, a form), its labels in reading order are the text. */
export function readingText(elements: readonly ScreenElement[]): string {
  return elements
    .filter((element) => ["text", "statictext", "heading", "label"].includes(element.role))
    .map((element) => element.value || element.name)
    .join("\n");
}

export type ScreenTextDetails = {
  url: string | null;
  /** Where the text below came from. */
  textSource: "accessibility" | "none";
  textNote?: string;
  text: string | null;
  selectedText: string | null;
  elements: string[];
};

/** What the read adds to "Screen details.json". */
export function screenTextDetails(read: ScreenRead | { unavailable: "permission" | "none" }, window: Rect, display: Rect): ScreenTextDetails {
  if ("unavailable" in read)
    return {
      url: null,
      textSource: "none",
      textNote: read.unavailable === "permission" ? "Mates isn't allowed to read apps' text on this Mac yet; use the pictures." : "This app doesn't share its text; use the pictures.",
      text: null,
      selectedText: null,
      elements: [],
    };
  const elements = screenElements(read.items, window, display);
  const body = read.text && read.text.trim() ? read.text : readingText(elements);
  const text = body.trim() ? cleanText(body) : null;
  const selected = read.selected?.trim() ? cleanText(read.selected, SELECTED_MAX_CHARS) : null;
  const empty = !text && !elements.length;
  return {
    url: pageUrl(read.items),
    textSource: empty ? "none" : "accessibility",
    ...(empty ? { textNote: "This app doesn't share its text; use the pictures." } : read.partial ? { textNote: "Only part of the window was read in time; the pictures show the rest." } : {}),
    text,
    selectedText: selected,
    elements: elements.map(elementLine),
  };
}
