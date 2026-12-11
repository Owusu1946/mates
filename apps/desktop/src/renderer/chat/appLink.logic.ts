/**
 * A link to an app running on this computer (a project's preview, code/AppPreview.ts): its port,
 * or null for any other link. Such links open in the preview panel, so the chat shows them as an
 * app, not as a web address with a site icon.
 */
export function localAppPort(href: string | undefined): string | null {
  try {
    const url = new URL(href ?? "");
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1" && url.hostname !== "[::1]") return null;
    return url.port || (url.protocol === "https:" ? "443" : "80");
  } catch {
    return null;
  }
}
