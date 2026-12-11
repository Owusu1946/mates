import * as NodePath from "node:path";

export const APP_SCHEME = "mates";
export const APP_HOST = "app";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

export function rendererFile(requestUrl: string, root: string): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) return null;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (path.includes("\\")) return null;
  const file = NodePath.resolve(root, `.${path === "/" ? "/index.html" : path}`);
  const relative = NodePath.relative(root, file);
  return relative && !relative.startsWith("..") && !NodePath.isAbsolute(relative) ? file : null;
}

export const FAVICON_PATH = "/favicon/";

export function faviconSite(requestUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST || !url.pathname.startsWith(FAVICON_PATH)) return null;
  let site: string;
  try {
    site = decodeURIComponent(url.pathname.slice(FAVICON_PATH.length)).toLowerCase();
  } catch {
    return null;
  }
  return /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(site) ? site : null;
}

export const faviconSources = (site: string) => [`https://icons.duckduckgo.com/ip3/${site}.ico`, `https://${site}/favicon.ico`, `https://www.google.com/s2/favicons?domain=${site}&sz=64`];

export const LOGO_PATH = "/logo";

const LOGO_HOST = /(^|\.)composio\.dev$/;
const LOGO_REPO = /^\/gh\/ComposioHQ\//;

export function logoSource(requestUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST || url.pathname !== LOGO_PATH) return null;
  const raw = url.searchParams.get("src");
  if (!raw) return null;
  try {
    const logo = new URL(raw);
    if (logo.protocol !== "https:" || logo.username || logo.password || logo.port) return null;
    const allowed = LOGO_HOST.test(logo.hostname) || (logo.hostname === "cdn.jsdelivr.net" && LOGO_REPO.test(logo.pathname));
    return allowed ? logo.href : null;
  } catch {
    return null;
  }
}
