export const COMPUTER_PARTITION = "persist:mates-computer";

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

export function retryDelay(attempt: number): number | null {
  if (attempt >= 20) return null;
  return Math.min(5_000, 1_000 + attempt * 500);
}

export const notReady = (status: number) => status >= 500 || status === 404;

export function sameSite(target: string, loaded: string | null): boolean {
  if (!loaded) return false;
  try {
    return new URL(target).origin === new URL(loaded).origin;
  } catch {
    return false;
  }
}
