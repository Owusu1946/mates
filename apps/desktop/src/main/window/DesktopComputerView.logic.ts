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

/**
 * How long to wait before loading the live view again after it failed: a desktop that has just
 * come on answers with an error until its screen server is up, so it's tried again, a little
 * slower each time, for about a minute; null when it's time to stop trying.
 */
export function retryDelay(attempt: number): number | null {
  if (attempt >= 20) return null;
  return Math.min(5_000, 1_000 + attempt * 500);
}

/** A response that means the screen server isn't answering yet (the provider's proxy says so). */
export const notReady = (status: number) => status >= 500 || status === 404;

/** Whether a navigation stays on the live view's own site (noVNC reconnecting, its own pages). */
export function sameSite(target: string, loaded: string | null): boolean {
  if (!loaded) return false;
  try {
    return new URL(target).origin === new URL(loaded).origin;
  } catch {
    return false;
  }
}
