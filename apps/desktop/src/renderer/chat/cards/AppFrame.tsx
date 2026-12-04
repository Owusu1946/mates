import { APP_SANDBOX, createAppBridge, type AppBridge } from "@muse-clone/pages";
import { use, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/account.ts";
import { Button } from "../../components/ui/Button.tsx";
import { cn } from "../../lib/utils.ts";
import { docUrl, pageCalls, useAppPage } from "../../remote/pages.ts";
import { useAppearance } from "../../theme/appearance.ts";
import { AppSendContext } from "../appPages.ts";
import { OpenPageContext } from "../openPage.ts";
import { platform } from "../../platform.ts";

/**
 * A live page in its sandboxed frame, talking to the app through the bridge (packages/pages app/).
 * Kept light for long chats: a frame starts only as it nears the screen, at most four run at once
 * (the one used longest ago steps down to a still tile that keeps its height, so nothing jumps),
 * and every frame shares one message listener. The page grows to fit its content, 48 to 720 px.
 */

const MAX_LIVE = 4;
/** A click or key in a frame lets its page use your apps for this long. */
const ENGAGED_MS = 10_000;

// One listener for every frame, routing by the window a message came from.
const routes = new Map<MessageEventSource, (data: unknown) => void>();
let listening = false;
function route(source: MessageEventSource, handle: (data: unknown) => void) {
  if (!listening) {
    window.addEventListener("message", (event) => event.source && routes.get(event.source)?.(event.data));
    listening = true;
  }
  routes.set(source, handle);
  return () => void routes.delete(source);
}

// The frames running now, oldest first; the newest beyond four sends the oldest to rest.
const live: { key: symbol; rest: () => void }[] = [];
function claim(key: symbol, rest: () => void) {
  const at = live.findIndex((slot) => slot.key === key);
  if (at !== -1) live.splice(at, 1);
  live.push({ key, rest });
  while (live.length > MAX_LIVE) live.shift()!.rest();
}
const release = (key: symbol) => {
  const at = live.findIndex((slot) => slot.key === key);
  if (at !== -1) live.splice(at, 1);
};

/** Heights pages reported, so a page coming back, or opened again, starts at its own size. */
const heights = new Map<string, number>();

type Props = {
  pageId: string;
  title: string;
  height?: number;
  /** Full screen or beside the chat: always running, as tall as its space. */
  fill?: boolean;
  /** Point mode: picking parts of the page; the page can end it (Escape). */
  pointing?: boolean;
  onPointEnded?: () => void;
  /** A part picked in Point mode, and what the person has selected (empty once they let go). */
  onPicked?: (text: string) => void;
  onSelected?: (text: string) => void;
};

export function AppFrame({ pageId, title, height: start, fill = false, pointing = false, onPointEnded, onPicked, onSelected }: Props) {
  const view = useAppPage(pageId).data;
  const { getToken } = useAuth();
  const send = use(AppSendContext);
  const openPage = use(OpenPageContext);
  const { dark } = useAppearance();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const bridge = useRef<AppBridge | null>(null);
  // The latest handlers, read when the page reports, so the bridge needn't be made again for them.
  const events = useRef({ onPointEnded, onPicked, onSelected });
  useEffect(() => {
    events.current = { onPointEnded, onPicked, onSelected };
  });
  const [running, setRunning] = useState(fill);
  const [height, setHeight] = useState(() => heights.get(pageId) ?? view?.height ?? start ?? 160);

  // Near the screen: take a running slot (a frame in full screen or the panel always runs).
  useEffect(() => {
    if (fill) return;
    const key = Symbol(pageId);
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      claim(key, () => setRunning(false));
      setRunning(true);
    }, { rootMargin: "600px 0px" });
    observer.observe(box.current!);
    return () => {
      observer.disconnect();
      release(key);
    };
  }, [fill, pageId]);

  // The bridge for this frame, made once the frame and the page's details are there.
  useLayoutEffect(() => {
    const element = frame.current;
    const target = element?.contentWindow;
    if (!running || !view || !element || !target) return;
    const calls = pageCalls(() => getToken(), pageId);
    let engagedUntil = 0;
    // Focus moving into the frame is seen here as the window losing it, with the frame active.
    const onBlur = () => requestAnimationFrame(() => {
      if (document.activeElement === element) engagedUntil = Date.now() + ENGAGED_MS;
    });
    window.addEventListener("blur", onBlur);
    const made = createAppBridge({
      theme: dark ? "dark" : "light",
      platform: platform.isDesktop ? "desktop" : "web",
      readOnly: false,
      uses: view.uses.uses,
      apps: view.uses.apps,
      adapter: {
        post: (message) => target.postMessage(message, "*"),
        send: async (text) => {
          if (!send) throw new Error("This page can’t send messages here.");
          send(text);
        },
        open: (url) => (openPage && /^https?:/i.test(url) ? openPage(url) : void window.open(url, "_blank")),
        setContext: (text) => calls.setContext(text),
        state: { get: calls.getState, set: calls.setState, keys: calls.stateKeys },
        shared: calls.shared,
        ask: calls.ask,
        data: calls.data,
        selected: (text) => events.current.onSelected?.(text),
        pointed: (part) => events.current.onPicked?.(part.text),
        pointEnded: () => events.current.onPointEnded?.(),
        callApp: calls.callApp,
        resize: (next) => {
          heights.set(pageId, next);
          if (!fill) setHeight(next);
        },
        engaged: () => Date.now() < engagedUntil,
        now: () => Date.now(),
      },
    });
    bridge.current = made;
    const unroute = route(target, (data) => made.handle(data));
    return () => {
      unroute();
      window.removeEventListener("blur", onBlur);
      bridge.current = null;
    };
    // The theme follows below without a new bridge; send and openPage are steady for a chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, view?.doc, pageId, fill]);

  useEffect(() => bridge.current?.setTheme(dark ? "dark" : "light"), [dark]);
  useEffect(() => bridge.current?.point(pointing), [pointing]);

  const shown = fill ? undefined : height;
  return (
    <div ref={box} className={cn("relative w-full overflow-hidden", fill ? "h-full" : "rounded-xl border border-line")} style={{ height: shown }}>
      {running && view ? (
        <iframe
          ref={frame}
          key={view.version}
          title={title}
          src={docUrl(view)}
          sandbox={APP_SANDBOX}
          referrerPolicy="no-referrer"
          className="block size-full border-0 bg-transparent"
        />
      ) : (
        <div className="flex size-full items-center justify-center gap-3 bg-soft text-sm text-ink-soft">
          {view ? (
            <>
              <span className="truncate">{title}</span>
              <Button size="xs" variant="outline" onClick={() => setRunning(true)}>
                Show
              </Button>
            </>
          ) : (
            <span className="size-4 animate-spin rounded-full border-2 border-ink-soft/40 border-r-transparent" aria-label="Loading the page" />
          )}
        </div>
      )}
    </div>
  );
}
