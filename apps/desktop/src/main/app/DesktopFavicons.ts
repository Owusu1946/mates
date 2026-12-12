import * as Electron from "electron";
import { faviconSources } from "./DesktopScheme.logic.ts";


type Icon = { body: ArrayBuffer; type: string } | null;

const cache = new Map<string, Promise<Icon>>();
const CACHE_LIMIT = 500;
const SOURCE_TIMEOUT_MS = 4000;
const MAX_BYTES = 256 * 1024;

async function fetchIcon(site: string): Promise<Icon> {
  for (const url of faviconSources(site)) {
    try {
      const response = await Electron.net.fetch(url, { signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS) });
      const type = response.headers.get("content-type") ?? "";
      if (!response.ok || !type.startsWith("image/")) continue;
      const body = await response.arrayBuffer();
      if (body.byteLength > 0 && body.byteLength <= MAX_BYTES) return { body, type };
    } catch {
    }
  }
  return null;
}

function iconFor(site: string): Promise<Icon> {
  let icon = cache.get(site);
  if (!icon) {
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    icon = fetchIcon(site);
    cache.set(site, icon);
  }
  return icon;
}

export async function faviconResponse(site: string): Promise<Response> {
  const icon = await iconFor(site);
  if (!icon) return new Response("No icon", { status: 404 });
  return new Response(icon.body, { headers: { "content-type": icon.type, "cache-control": "max-age=86400" } });
}

const logos = new Map<string, Promise<Icon>>();

async function fetchLogo(url: string): Promise<Icon> {
  try {
    const response = await Electron.net.fetch(url, { signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS) });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("image/")) return null;
    const body = await response.arrayBuffer();
    return body.byteLength > 0 && body.byteLength <= MAX_BYTES ? { body, type } : null;
  } catch {
    return null;
  }
}

export async function logoResponse(url: string): Promise<Response> {
  let logo = logos.get(url);
  if (!logo) {
    if (logos.size >= CACHE_LIMIT) logos.delete(logos.keys().next().value!);
    logo = fetchLogo(url);
    logos.set(url, logo);
  }
  const icon = await logo;
  if (!icon) return new Response("No logo", { status: 404 });
  return new Response(icon.body, { headers: { "content-type": icon.type, "cache-control": "max-age=86400" } });
}
