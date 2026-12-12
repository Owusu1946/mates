import { CANVAS, sceneHtml, sceneOf } from "@muse-clone/decks";
import { useLayoutEffect, useRef, useState } from "react";
import type { DeckContent } from "../../remote/decks.ts";

function slideHtml(deck: DeckContent, index: number) {
  try {
    return deck.slides[index] ? sceneHtml(sceneOf(deck, index)) : null;
  } catch {
    return null;
  }
}

export function SlideView({ deck, index, className }: { deck: DeckContent; index: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const html = slideHtml(deck, index);
  return (
    <div ref={box} className={`relative aspect-video overflow-hidden bg-soft ${className ?? ""}`}>
      {html && width > 0 && (
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{ width: CANVAS.width, height: CANVAS.height, transform: `scale(${width / CANVAS.width})` }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </div>
  );
}
