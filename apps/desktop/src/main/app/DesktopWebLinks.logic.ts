export function isAppUrl(url: string, appEntry: string): boolean {
  if (appEntry.startsWith("file:")) return url.split(/[?#]/)[0] === appEntry;
  return url === appEntry || url.startsWith(appEntry.endsWith("/") ? appEntry : `${appEntry}/`);
}

const ALLOWED_PERMISSIONS = new Set(["clipboard-sanitized-write", "media"]);

export function isAllowedPermission(permission: string, pageUrl: string, appEntry: string): boolean {
  return ALLOWED_PERMISSIONS.has(permission) && isAppUrl(pageUrl, appEntry);
}

export function externalUrl(url: string): string | null {
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "sms:" ? url : null;
  } catch {
    return null;
  }
}
