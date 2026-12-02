import { APP_HELPER, appThemeStyle } from "./helper.js";
import { KIT_CSS, KIT_SPRITE } from "./kit.js";

/**
 * A mate's app as it's served: the page as written, with the theme's colours, the design kit
 * (kit.ts) and the bridge client placed first in <head>, so they're there before any of the page's
 * own styles and scripts, which can build on them. The kit's icons go first in <body>. Anything
 * that could take the document somewhere else first (a <base>, a meta refresh, a CSP of its own)
 * is taken out; the real policy is the response's header (csp.ts).
 */

const PREAMBLE = /<(?:base\b|meta\b[^>]*http-equiv\s*=\s*["']?(?:refresh|content-security-policy)\b)[^>]*>/gi;

export function stripPreamble(html: string): string {
  return html.replace(PREAMBLE, "");
}

/** Puts `insert` right after the first `<tag ...>`; false when there's no such tag. */
function after(page: string, tag: RegExp, insert: string): string | null {
  const found = tag.exec(page);
  return found ? page.slice(0, found.index + found[0].length) + insert + page.slice(found.index + found[0].length) : null;
}

export function buildAppDocument(html: string, options: { accent: { light: string; dark: string } }): string {
  const head = `<meta name="color-scheme" content="light dark"><style>${appThemeStyle(options.accent)}</style><style>${KIT_CSS}</style><script>${APP_HELPER}</script>`;
  let page = stripPreamble(html);
  page = after(page, /<body\b[^>]*>/i, KIT_SPRITE) ?? page;
  const withHead = after(page, /<head\b[^>]*>/i, head) ?? after(page, /<html\b[^>]*>/i, `<head>${head}</head>`);
  if (withHead) return withHead.includes(KIT_SPRITE) ? withHead : withHead.replace(/<\/head>/i, `</head>${KIT_SPRITE}`);
  return `<!doctype html><html><head>${head}</head><body>${KIT_SPRITE}${page}</body></html>`;
}
