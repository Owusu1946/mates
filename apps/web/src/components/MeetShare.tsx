import { useEffect, useMemo, useState } from "react";
import { sceneHtml, sceneOf, type Deck } from "@muse-clone/decks";

type State = { deckId: string; slide: number; mode: string; version: number } | null;
type Shown = Pick<Deck, "title" | "theme" | "meta" | "slides" | "sources"> & { id: string; version: number };

const POLL_MS = 700;

export function presentationUrl(api: string, meeting: string, auth: { s?: string; t?: string }, deck = false) {
  const query = new URLSearchParams(auth.s ? { s: auth.s } : { t: auth.t ?? "" });
  return `${api}/site/meetings/${encodeURIComponent(meeting)}/presentation${deck ? "/deck" : ""}?${query}`;
}

export function usePresentation(api: string, meeting: string, auth: { s?: string; t?: string }, enabled = true) {
  const [state, setState] = useState<State>(null);
  const [deck, setDeck] = useState<Shown | null>(null);
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let loaded: { id: string; version: number } | null = null;
    const tick = async () => {
      try {
        const response = await fetch(presentationUrl(api, meeting, auth), { cache: "no-store" });
        if (response.status === 404) return setEnded(true);
        if (!response.ok) return;
        const next = ((await response.json()) as { presentation: State }).presentation;
        if (stopped) return;
        setState(next);
        if (next && (loaded?.id !== next.deckId || loaded.version !== next.version)) {
          const body = (await (await fetch(presentationUrl(api, meeting, auth, true), { cache: "no-store" })).json()) as { deck?: Shown };
          if (body.deck && !stopped) {
            loaded = { id: body.deck.id, version: body.deck.version };
            setDeck(body.deck);
          }
        }
      } catch {
      }
    };
    void tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [api, meeting, auth.s, auth.t, enabled]);
  const shown = state && deck && deck.id === state.deckId ? { deck, index: Math.min(deck.slides.length, Math.max(1, state.slide)) - 1 } : null;
  return { shown, ended };
}

export function Slide({ deck, index, width = 1280 }: { deck: Shown; index: number; width?: number }) {
  const html = useMemo(() => sceneHtml(sceneOf(deck, index)), [deck, index]);
  const scale = width / 1280;
  return (
    <div style={{ width, height: 720 * scale, overflow: "hidden", position: "relative" }}>
      <div key={`${deck.id}:${deck.version}:${index}`} className="slide-in" style={{ width: 1280, height: 720, transform: `scale(${scale})`, transformOrigin: "top left" }} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

export function MeetShareFromUrl() {
  const query = new URLSearchParams(window.location.search);
  const [meeting, share, api] = [query.get("m"), query.get("s"), query.get("api")];
  if (!meeting || !share || !api?.startsWith("https://")) return <Card text="Mates" />;
  return <LiveShare meeting={meeting} share={share} api={api} />;
}

function LiveShare({ meeting, share, api }: { meeting: string; share: string; api: string }) {
  const auth = useMemo(() => ({ s: share }), [share]);
  const { shown, ended } = usePresentation(api, meeting, auth);
  if (!shown) return <Card text={ended ? "Thanks for watching" : "Mates"} />;
  return (
    <div style={{ width: 1280, height: 720, position: "relative" }}>
      <Slide deck={shown.deck} index={shown.index} />
      <div style={{ position: "absolute", right: 24, bottom: 18, padding: "6px 12px", borderRadius: 999, background: "rgba(10,10,10,0.55)", color: "#ffffff", fontFamily: "Arial, Helvetica, sans-serif", fontSize: 18, fontVariantNumeric: "tabular-nums" }}>
        {shown.index + 1} / {shown.deck.slides.length}
      </div>
    </div>
  );
}

function Card({ text }: { text: string }) {
  return (
    <div style={{ width: 1280, height: 720, display: "flex", alignItems: "center", justifyContent: "center", background: "#f5f5f4", color: "#1c1917", fontFamily: "Arial, Helvetica, sans-serif", fontSize: 40, fontWeight: 600 }}>
      {text}
    </div>
  );
}
