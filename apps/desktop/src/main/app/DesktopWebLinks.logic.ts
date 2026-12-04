/**
 * Where a URL may go. The app's own pages are the dev server in development and the bundled
 * index.html when installed; anything else is someone else's site.
 */

export function isAppUrl(url: string, appEntry: string): boolean {
  if (appEntry.startsWith("file:")) return url.split(/[?#]/)[0] === appEntry;
  return url === appEntry || url.startsWith(appEntry.endsWith("/") ? appEntry : `${appEntry}/`);
}

/**
 * The permissions the app's own pages get: only writing to the clipboard (copying an import
 * prompt). Electron routes clipboard writes through the permission handlers, so refusing
 * everything would break Copy. Anything else, or any other page, is refused.
 */
// "media" is the microphone for dictation; the camera is refused (DesktopWebLinks.ts checks what's asked for).
const ALLOWED_PERMISSIONS = new Set(["clipboard-sanitized-write", "media"]);

export function isAllowedPermission(permission: string, pageUrl: string, appEntry: string): boolean {
  return ALLOWED_PERMISSIONS.has(permission) && isAppUrl(pageUrl, appEntry);
}

/**
 * A link that should open outside the app, or null when it should open nowhere: https in the
 * system browser, and sms: in Messages with the text filled in (linking a phone for texting your
 * mates; the person still presses send).
 */
export function externalUrl(url: string): string | null {
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "sms:" ? url : null;
  } catch {
    return null;
  }
}
