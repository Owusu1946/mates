import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";

/**
 * A project's running app in the side panel (main/code/AppPreview.ts). The page itself is laid over
 * this slot by the main process, as T3 Code's BrowserSurfaceSlot does; it can float in a
 * picture-in-picture window and come back here.
 */

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};

const dialogOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

export function AppPreviewPanel({ projectId, name, url }: { projectId: string; name: string; url: string }) {
  const space = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<AppPreviewState>({ projectId, url, title: "", loading: true, canGoBack: false, canGoForward: false, pip: false });
  const hidden = useRef(false);
  const place = useRef(() => {});
  const preview = window.mates.appPreview;

  useEffect(() => preview.onState((next) => next.projectId === projectId && setState(next)), [preview, projectId]);
  // Opening the panel brings the page here, from a float too.
  useEffect(() => preview.dock(projectId), [preview, projectId]);
  useEffect(() => {
    hidden.current = Boolean(state.error) || state.pip;
    place.current();
  }, [state.error, state.pip]);

  useLayoutEffect(() => {
    const element = space.current!;
    let frame = 0;
    place.current = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        preview.place(projectId, { x: rect.left, y: rect.top, width: rect.width, height: rect.height }, !dialogOpen() && !hidden.current);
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
      // Leaving the panel floats the page rather than hiding it, as T3 Code floats a closed panel's tab.
      preview.leave(projectId);
    };
  }, [preview, projectId]);

  const host = hostOf(state.url || url);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-line px-1.5">
        <Button variant="ghost-muted" size="icon-xs" icon="chevronLeft" aria-label="Back" disabled={!state.canGoBack || state.pip} onClick={() => preview.act(projectId, "back")} />
        <Button variant="ghost-muted" size="icon-xs" icon="chevronRight" aria-label="Forward" disabled={!state.canGoForward || state.pip} onClick={() => preview.act(projectId, "forward")} />
        <Button variant="ghost-muted" size="icon-xs" icon={state.loading ? "x" : "retry"} aria-label={state.loading ? "Stop loading" : "Reload"} onClick={() => preview.act(projectId, state.loading ? "stop" : "reload")} />
        <div className="flex min-w-0 flex-1 items-center gap-2 px-2">
          <Icon name="play" size={14} />
          <span className="min-w-0 truncate text-xs">
            <span className="text-ink">{state.title || name}</span>
            {host && <span className="text-ink-soft"> · {host}</span>}
          </span>
        </div>
        <Button variant="ghost-muted" size="icon-xs" icon="pip" aria-label="Picture in picture" disabled={state.pip} onClick={() => preview.float(projectId)} />
        <Button variant="ghost-muted" size="icon-xs" icon="external" aria-label="Open in your browser" onClick={() => preview.act(projectId, "external")} />
        <Button variant="ghost-muted" size="icon-xs" icon="square" aria-label="Stop the app" onClick={() => preview.stop(projectId)} />
      </div>
      <div className="relative h-0.5 shrink-0 overflow-hidden">{state.loading && !state.pip && <span className="absolute inset-y-0 w-1/3 animate-[page-load_1.1s_ease-in-out_infinite] bg-brand" />}</div>
      <div ref={space} className="relative min-h-0 flex-1 bg-canvas">
        {state.pip ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-ink-soft">
            <Icon name="pip" size={20} />
            {name} is playing in picture in picture.
            <Button size="sm" variant="outline" onClick={() => preview.dock(projectId)}>
              Bring it back here
            </Button>
          </div>
        ) : (
          state.error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-ink-soft">
              <Icon name="alert" size={20} />
              {state.error}
              <Button size="sm" variant="outline" onClick={() => preview.act(projectId, "reload")}>
                Try again
              </Button>
            </div>
          )
        )}
      </div>
    </div>
  );
}
