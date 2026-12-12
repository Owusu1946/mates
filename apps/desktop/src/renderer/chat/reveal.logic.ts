export const CATCH_UP_MS = 300;
const MIN_RATE = 400;
export const JUMP_CHARS = 1200;

export function revealNext(shown: number, total: number, elapsedMs: number): number {
  if (shown >= total) return total;
  const behind = total - shown;
  if (behind > JUMP_CHARS) return total;
  const rate = Math.max(MIN_RATE, (behind * 1000) / CATCH_UP_MS);
  return Math.min(total, shown + Math.max(1, Math.round((rate * elapsedMs) / 1000)));
}

export function cutAt(text: string, count: number): string {
  if (count >= text.length) return text;
  let end = count;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  const space = text.lastIndexOf(" ", end);
  return text.slice(0, space > end - 12 && space > 0 ? space : end);
}
