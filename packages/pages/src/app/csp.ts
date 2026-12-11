export const APP_CDNS = ["https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net", "https://unpkg.com"] as const;
const FONT_STYLES = "https://fonts.googleapis.com";
const FONT_FILES = "https://fonts.gstatic.com";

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

export function appDocumentHeaders(options: { frameAncestors: string[]; cache: "immutable" | "public" | "none" }): Record<string, string> {
  return {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": `${APP_CSP}; frame-ancestors ${options.frameAncestors.join(" ") || "'none'"}`,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "cross-origin",
    "cache-control": options.cache === "immutable" ? "private, max-age=31536000, immutable" : options.cache === "public" ? "public, max-age=31536000, immutable" : "no-store",
  };
}
