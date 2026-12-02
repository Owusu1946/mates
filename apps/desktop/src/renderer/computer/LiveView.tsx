import { useLayoutEffect, useRef } from "react";
import { useWatchingComputer } from "../remote/computer.ts";

/** A dialog or popover open over the app: the live view steps aside so it isn't covered. */
const dialogOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

/**
 * Your computer's screen, live: holds the space where the main process lays the noVNC view
 * (main/window/DesktopComputerView.ts), and tells it where that is whenever it moves. While it's
 * mounted, the app counts as watching, so the desktop stays on and the mate works at a pace you can
 * follow. With control, your mouse and keys go straight to the desktop through it.
 */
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

  // A new link (control changing hands, a fresh stream) goes to the view at once.
  useLayoutEffect(() => place.current(), [url]);

  return (
    <div
      ref={space}
      aria-label={control ? "Your computer's screen. You have the mouse." : "Your computer's screen, live"}
      className="relative h-full w-full overflow-hidden rounded-lg border border-line bg-black"
    />
  );
}
