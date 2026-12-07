import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { clampSize, parseSavedSize } from "../code/panelSize.logic.ts";

type Options = {
  storageKey: string;
  property: `--${string}`;
  axis: "x" | "y";
  edge: "start" | "end";
  defaultSize: number;
  min: number;
  max: () => number;
};

type Session = { start: number; from: number; host: HTMLElement; frame: number; latest: number };

function readSaved(key: string): number | null {
  try {
    return parseSavedSize(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function useResizable({ storageKey, property, axis, edge, defaultSize, min, max }: Options) {
  const [size, setSize] = useState(() => readSaved(storageKey) ?? defaultSize);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<Session | null>(null);

  const at = (event: PointerEvent) => (axis === "x" ? event.clientX : event.clientY);
  const sizeFor = (active: Session, position: number) => {
    const delta = (position - active.start) * (edge === "start" ? -1 : 1);
    return clampSize(active.from + delta, min, max(), defaultSize);
  };

  const handleProps = {
    role: "separator" as const,
    "aria-orientation": axis === "x" ? ("vertical" as const) : ("horizontal" as const),
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const host = event.currentTarget.parentElement;
      if (event.button !== 0 || !host) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
      const shown = axis === "x" ? host.getBoundingClientRect().width : host.getBoundingClientRect().height;
      drag.current = { start: at(event), from: clampSize(shown, min, max(), defaultSize), host, frame: 0, latest: at(event) };
      setDragging(true);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const active = drag.current;
      if (!active) return;
      active.latest = at(event);
      if (active.frame) return;
      active.frame = requestAnimationFrame(() => {
        active.frame = 0;
        active.host.style.setProperty(property, `${sizeFor(active, active.latest)}px`);
      });
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const active = drag.current;
      if (!active) return;
      cancelAnimationFrame(active.frame);
      document.body.style.removeProperty("cursor");
      const next = sizeFor(active, at(event));
      drag.current = null;
      setDragging(false);
      setSize(next);
      try {
        localStorage.setItem(storageKey, String(next));
      } catch {
      }
    },
  };

  const hostStyle = { [property]: `${Math.max(size, min)}px` } as CSSProperties;
  return { hostStyle, handleProps, dragging };
}
