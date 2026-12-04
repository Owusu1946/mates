import { useLayoutEffect, useRef } from "react";
import { useWatchingComputer } from "../remote/computer.ts";
import { platform } from "../platform.ts";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";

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
  useWatchingComputer(platform.hasLiveComputerView);

  useLayoutEffect(() => {
    if (!platform.hasLiveComputerView) return;
    const element = space.current;
    if (!element) return;
    let frame = 0;
    place.current = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        platform.computer.show(latest.current, { x: rect.left, y: rect.top, width: rect.width, height: rect.height }, !dialogOpen());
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
      platform.computer.close();
    };
  }, []);

  // A new link (control changing hands, a fresh stream) goes to the view at once.
  useLayoutEffect(() => place.current(), [url]);

  if (!platform.hasLiveComputerView) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg border border-line bg-soft p-5 text-center">
        <Icon name="monitor" size={24} className="text-ink-soft" />
        <p className="max-w-sm text-sm text-ink-soft">Open the remote screen in a new tab to view it. Use the desktop app to keep it beside your chat.</p>
        <Button size="sm" variant="outline" icon="external" onClick={() => platform.pages.openExternal(url)}>Open remote screen</Button>
      </div>
    );
  }

  return (
    <div
      ref={space}
      aria-label={control ? "Your computer's screen. You have the mouse." : "Your computer's screen, live"}
      className="relative h-full w-full overflow-hidden rounded-lg border border-line bg-black"
    />
  );
}
