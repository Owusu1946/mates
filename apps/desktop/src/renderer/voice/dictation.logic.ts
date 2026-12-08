import { heardSoFar } from "./holdToTalk.logic.ts";


export type DictationClock = { startedAt: number; pausedAt: number | null; pausedMs: number };

const FINISH_MS = 900;

export const startClock = (now: number): DictationClock => ({ startedAt: now, pausedAt: null, pausedMs: 0 });

export const pauseClock = (clock: DictationClock, now: number): DictationClock => (clock.pausedAt === null ? { ...clock, pausedAt: now } : clock);

export const resumeClock = (clock: DictationClock, now: number): DictationClock =>
  clock.pausedAt === null ? clock : { ...clock, pausedAt: null, pausedMs: clock.pausedMs + (now - clock.pausedAt) };

export function activeMs(clock: DictationClock, now: number): number {
  const until = clock.pausedAt ?? now;
  return Math.max(0, until - clock.startedAt - clock.pausedMs);
}

export function finalWords(transcript: string, clock: DictationClock, now: number): string {
  const active = activeMs(clock, now);
  return active === 0 ? "" : heardSoFar(transcript, active + FINISH_MS);
}

export function joinDictation(draft: string, words: string): string {
  if (!words) return draft;
  if (!draft.trim()) return words;
  return /\s$/.test(draft) ? `${draft}${words}` : `${draft} ${words}`;
}
