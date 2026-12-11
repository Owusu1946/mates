/** Rubber-band pull past the resting offset (iOS automatic content inset aware). */
export function pullDistanceFromScroll(offsetY: number, insetTop: number) {
  "worklet";
  return Math.max(0, -(offsetY + insetTop));
}