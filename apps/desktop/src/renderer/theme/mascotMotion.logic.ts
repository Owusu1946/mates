export const BEAT_MS = 1400;
export const LARGE_MASCOT_PX = 56;
const LIST_MASCOT_PX = 48;

const ACTIVE_STATES = new Set(["listening", "thinking", "searching", "working", "excited", "happy"]);

export type Machine = { cores?: number; memoryGb?: number };

export function isLowEnd({ cores, memoryGb }: Machine): boolean {
  return (cores !== undefined && cores <= 4) || (memoryGb !== undefined && memoryGb <= 4);
}

export function frameIntervalFor(size: number, lowEnd: boolean): number {
  const fps = size <= LIST_MASCOT_PX ? (lowEnd ? 24 : 30) : lowEnd ? 30 : 60;
  return Math.round(1000 / fps);
}

type MotionInput = { state: string; size: number; onScreen: boolean; pageVisible: boolean; reducedMotion: boolean; beat: boolean; still?: boolean };

export function shouldAnimate({ state, size, onScreen, pageVisible, reducedMotion, beat, still = false }: MotionInput): boolean {
  if (still || reducedMotion || !onScreen || !pageVisible) return false;
  return ACTIVE_STATES.has(state) || beat || size >= LARGE_MASCOT_PX;
}
