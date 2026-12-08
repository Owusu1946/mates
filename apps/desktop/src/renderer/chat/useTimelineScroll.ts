import { useLayoutEffect, useRef, useState, type UIEvent } from "react";
import { afterNewAtEnd, afterUserScroll, atEnd, FOLLOWING, isScrollKey, type Follow } from "./timelineFollow.logic.ts";

const scrollMemory = new Map<string, { top: number; atEnd: boolean }>();

const NEAR_TOP_PX = 400;
const GESTURE_MS = 250;
const SETTLE_FRAMES = 4;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useTimelineScroll(key: string, content: string, forceFollow: boolean, onNearTop?: () => void) {
  const scroller = useRef<HTMLDivElement>(null);
  const composerDock = useRef<HTMLDivElement>(null);
  const followRef = useRef<Follow>(FOLLOWING);
  const [follow, setFollow] = useState<Follow>(FOLLOWING);
  const gestureUntil = useRef(0);
  const dragging = useRef(false);

  const commit = (next: Follow) => {
    if (next === followRef.current) return;
    followRef.current = next;
    setFollow(next);
  };
  const toEnd = () => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  };
  const settleAtEnd = () => {
    let frames = 0;
    const step = () => {
      if (followRef.current.mode !== "following") return;
      toEnd();
      if (++frames < SETTLE_FRAMES) requestAnimationFrame(step);
    };
    step();
  };

  useLayoutEffect(() => {
    const element = scroller.current!;
    const saved = scrollMemory.get(key);
    if (saved && !saved.atEnd) {
      element.scrollTop = saved.top;
      commit({ mode: "away", unseen: false });
    } else {
      commit(FOLLOWING);
      settleAtEnd();
    }
  }, [key]);

  useLayoutEffect(() => {
    if (forceFollow) commit(FOLLOWING);
    if (followRef.current.mode === "following") settleAtEnd();
    else commit(afterNewAtEnd(followRef.current));
  }, [content, forceFollow]);

  useLayoutEffect(() => {
    const element = scroller.current!;
    const inner = element.firstElementChild;
    const dock = composerDock.current;
    if (!inner || !dock) return;
    const observer = new ResizeObserver(() => {
      element.style.setProperty("--composer-viewport-height", `${element.clientHeight}px`);
      element.style.scrollPaddingBottom = `${dock.offsetHeight}px`;
      if (followRef.current.mode === "following") element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    observer.observe(inner);
    observer.observe(dock);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = scroller.current!;
    const gesture = () => {
      gestureUntil.current = performance.now() + GESTURE_MS;
    };
    const key = (event: KeyboardEvent) => isScrollKey(event.key) && gesture();
    const press = (event: PointerEvent) => {
      if (event.target === element) dragging.current = true;
    };
    const release = () => {
      dragging.current = false;
    };
    element.addEventListener("wheel", gesture, { passive: true });
    element.addEventListener("touchmove", gesture, { passive: true });
    element.addEventListener("keydown", key);
    element.addEventListener("pointerdown", press);
    window.addEventListener("pointerup", release);
    return () => {
      element.removeEventListener("wheel", gesture);
      element.removeEventListener("touchmove", gesture);
      element.removeEventListener("keydown", key);
      element.removeEventListener("pointerdown", press);
      window.removeEventListener("pointerup", release);
    };
  }, []);

  const onScroll = (event: UIEvent<HTMLElement>) => {
    const element = event.currentTarget;
    const end = atEnd(element.scrollHeight, element.scrollTop, element.clientHeight);
    scrollMemory.set(key, { top: element.scrollTop, atEnd: end });
    if (dragging.current || performance.now() < gestureUntil.current) commit(afterUserScroll(followRef.current, end));
    if (element.scrollTop < NEAR_TOP_PX) onNearTop?.();
  };

  const jumpToEnd = () => {
    const element = scroller.current;
    if (!element) return;
    commit(FOLLOWING);
    if (reducedMotion()) return settleAtEnd();
    element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
    setTimeout(() => followRef.current.mode === "following" && settleAtEnd(), 450);
  };

  return { scroller, composerDock, onScroll, follow, jumpToEnd };
}
