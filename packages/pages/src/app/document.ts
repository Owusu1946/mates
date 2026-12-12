import { APP_HELPER, appThemeStyle } from "./helper.js";
import { KIT_CSS, KIT_SPRITE } from "./kit.js";


const PREAMBLE = /<(?:base\b|meta\b[^>]*http-equiv\s*=\s*["']?(?:refresh|content-security-policy)\b)[^>]*>/gi;

export function stripPreamble(html: string): string {
  return html.replace(PREAMBLE, "");
}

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
