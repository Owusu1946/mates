import PolygonAvatar, { DEFAULT_GRADIENT, shapeOf, type PolygonState, type ShapeName } from "@muse-clone/mascot";
import { useMotionBeat, useOnScreen, usePageVisible } from "../../hooks/useMascotMotion.ts";
import { useReducedMotion } from "../../hooks/useReducedMotion.ts";
import { frameIntervalFor, isLowEnd, shouldAnimate } from "../../theme/mascotMotion.logic.ts";
import type { Gradient } from "../../theme/matePalette.ts";

type MascotProps = {
  size: number;
  state?: PolygonState;
  gradient?: Gradient;
  shape?: ShapeName;
  still?: boolean;
};

const lowEnd = isLowEnd({ cores: navigator.hardwareConcurrency, memoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory });

export function Mascot({ size, state = "idle", gradient = DEFAULT_GRADIENT, shape = "hexagon", still = false }: MascotProps) {
  const [ref, onScreen] = useOnScreen<HTMLSpanElement>();
  const pageVisible = usePageVisible();
  const reducedMotion = useReducedMotion();
  const beat = useMotionBeat(state);
  const animate = shouldAnimate({ state, size, onScreen, pageVisible, reducedMotion, beat, still });
  return (
    <span ref={ref} className="inline-flex shrink-0" style={{ width: size, height: size }}>
      <PolygonAvatar size={size} state={state} gradient={gradient} shape={shapeOf(shape)} title={null} paused={!animate} frameInterval={frameIntervalFor(size, lowEnd)} />
    </span>
  );
}
