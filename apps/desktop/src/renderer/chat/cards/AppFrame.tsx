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


const MAX_LIVE = 4;
const ENGAGED_MS = 10_000;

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

const heights = new Map<string, number>();

type Props = {
  pageId: string;
  title: string;
  height?: number;
  fill?: boolean;
  pointing?: boolean;
  onPointEnded?: () => void;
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
  const events = useRef({ onPointEnded, onPicked, onSelected });
  useEffect(() => {
    events.current = { onPointEnded, onPicked, onSelected };
  });
  const [running, setRunning] = useState(fill);
  const [height, setHeight] = useState(() => heights.get(pageId) ?? view?.height ?? start ?? 160);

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

  useLayoutEffect(() => {
    const element = frame.current;
    const target = element?.contentWindow;
    if (!running || !view || !element || !target) return;
    const calls = pageCalls(() => getToken(), pageId);
    let engagedUntil = 0;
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
