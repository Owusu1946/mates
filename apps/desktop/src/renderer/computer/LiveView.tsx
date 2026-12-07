import { useLayoutEffect, useRef } from "react";
import { useWatchingComputer } from "../remote/computer.ts";

const dialogOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

export function LiveView({ url, control }: { url: string; control: boolean }) {
  const space = useRef<HTMLDivElement>(null);
  const latest = useRef(url);
  latest.current = url;
  const place = useRef(() => {});
  useWatchingComputer(true);

  useLayoutEffect(() => {
    const element = space.current!;
    let frame = 0;
    place.current = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        window.mates.computer.show(latest.current, { x: rect.left, y: rect.top, width: rect.width, height: rect.height }, !dialogOpen());
      });
    };
    const placeNow = () => place.current();
    placeNow();
    const resized = new ResizeObserver(placeNow);
    resized.observe(element);
    const dialogs = new MutationObserver(placeNow);
    dialogs.observe(document.body, { childList: true });
    window.addEventListener("resize", placeNow);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      dialogs.disconnect();
      window.removeEventListener("resize", placeNow);
      window.mates.computer.close();
    };
  }, []);

  useLayoutEffect(() => place.current(), [url]);

  return (
    <div
      ref={space}
      aria-label={control ? "Your computer's screen. You have the mouse." : "Your computer's screen, live"}
      className="relative h-full w-full overflow-hidden rounded-lg border border-line bg-black"
    />
  );
}
