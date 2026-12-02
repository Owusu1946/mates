import { APP_HELPER, appThemeStyle } from "./helper.js";

/**
 * A mate's app as it's served: the page as written, with the theme's colours and the bridge client
 * placed first in <head>, so they're there before any of the page's own scripts run. Anything that
 * could take the document somewhere else first (a <base>, a meta refresh, a CSP of its own) is
 * taken out; the real policy is the response's header (csp.ts).
 */

const PREAMBLE = /<(?:base\b|meta\b[^>]*http-equiv\s*=\s*["']?(?:refresh|content-security-policy)\b)[^>]*>/gi;

export function stripPreamble(html: string): string {
  return html.replace(PREAMBLE, "");
}

export function buildAppDocument(html: string, options: { accent: { light: string; dark: string } }): string {
  const head = `<meta name="color-scheme" content="light dark"><style>${appThemeStyle(options.accent)}</style><script>${APP_HELPER}</script>`;
  const page = stripPreamble(html);
  const opened = /<head\b[^>]*>/i.exec(page);
  if (opened) return page.slice(0, opened.index + opened[0].length) + head + page.slice(opened.index + opened[0].length);
  const root = /<html\b[^>]*>/i.exec(page);
  if (root) return `${page.slice(0, root.index + root[0].length)}<head>${head}</head>${page.slice(root.index + root[0].length)}`;
  return `<!doctype html><html><head>${head}</head><body>${page}</body></html>`;
}
