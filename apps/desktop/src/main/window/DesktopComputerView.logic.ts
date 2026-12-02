/**
 * Your computer's live view beside the chat (DesktopComputerView.ts): the noVNC page the API links
 * to, in its own sandboxed view. Only that link's own site may load there, over https.
 */

/** Its own session, apart from the app's and the page panel's: nothing shared with either. */
export const COMPUTER_PARTITION = "persist:mates-computer";

/** A live-view link the view may load: https, without a username or password in it. */
export function liveViewUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Whether a navigation stays on the live view's own site (noVNC reconnecting, its own pages). */
export function sameSite(target: string, loaded: string | null): boolean {
  if (!loaded) return false;
  try {
    return new URL(target).origin === new URL(loaded).origin;
  } catch {
    return false;
  }
}
