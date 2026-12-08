export const MIN_HOLD_MS = 350;
const WORDS_PER_SECOND = 2.6;
const FIRST_WORD_MS = 450;

export type HoldOutcome = "send" | "tooShort";

export function releaseOutcome(heldMs: number): HoldOutcome {
  return heldMs >= MIN_HOLD_MS ? "send" : "tooShort";
}

export function heardSoFar(transcript: string, heldMs: number): string {
  const words = transcript.split(/\s+/).filter(Boolean);
  const count = Math.max(0, Math.floor(((heldMs - FIRST_WORD_MS) / 1000) * WORDS_PER_SECOND) + 1);
  return words.slice(0, Math.min(words.length, heldMs < FIRST_WORD_MS ? 0 : count)).join(" ");
}

export function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
