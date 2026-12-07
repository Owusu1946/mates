import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "../hooks/useReducedMotion.ts";
import { cutAt, revealNext } from "./reveal.logic.ts";

export function useRevealedText(text: string): string {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(text.length);
  const shownRef = useRef(shown);

  useEffect(() => {
    if (reduced) {
      shownRef.current = text.length;
      setShown(text.length);
      return;
    }
    if (shownRef.current >= text.length) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = revealNext(shownRef.current, text.length, now - last);
      last = now;
      shownRef.current = next;
      setShown(next);
      if (next < text.length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, reduced]);

  return cutAt(text, Math.min(shown, text.length));
}
