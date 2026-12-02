/**
 * What a mate's app may load. Three package CDNs and Google Fonts, none of which reveals the page's
 * address to anyone else; no images from arbitrary hosts (no tracking pixels), no calls out except
 * those CDNs, no forms posting anywhere, no frames. Served as a header with `sandbox`, so the app
 * runs in an origin of its own even when its address is opened directly.
 */

export const APP_CDNS = ["https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net", "https://unpkg.com"] as const;
const FONT_STYLES = "https://fonts.googleapis.com";
const FONT_FILES = "https://fonts.gstatic.com";

/** The frame's sandbox: scripts and forms run, and nothing else: no same origin, no top navigation, no popups of its own. */
export const APP_SANDBOX = "allow-scripts allow-forms";

const cdns = APP_CDNS.join(" ");

export const APP_CSP = [
  `sandbox ${APP_SANDBOX}`,
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' ${cdns}`,
  `style-src 'unsafe-inline' ${cdns} ${FONT_STYLES}`,
  `font-src data: ${cdns} ${FONT_FILES}`,
  `img-src data: blob: ${cdns}`,
  "media-src data: blob:",
  `connect-src ${cdns}`,
  "worker-src blob:",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "manifest-src 'none'",
].join("; ");

/** Headers for an app document. A version never changes, so it's cached for good. */
export function appDocumentHeaders(options: { frameAncestors: string[]; cache: "immutable" | "public" | "none" }): Record<string, string> {
  return {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": `${APP_CSP}; frame-ancestors ${options.frameAncestors.join(" ") || "'none'"}`,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "cross-origin",
    // A version never changes: kept for good, by the viewer only (signed) or by anyone (a shared link).
    "cache-control": options.cache === "immutable" ? "private, max-age=31536000, immutable" : options.cache === "public" ? "public, max-age=31536000, immutable" : "no-store",
  };
}
