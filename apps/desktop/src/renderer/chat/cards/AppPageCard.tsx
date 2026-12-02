import { use, useState } from "react";
import { useAuth } from "../../auth/account.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Dialog } from "../../components/ui/Dialog.tsx";
import type { Card } from "../../data/sampleCrew.ts";
import { cn } from "../../lib/utils.ts";
import { sharePage } from "../../remote/pages.ts";
import { AppQuoteContext, OpenAppContext } from "../appPages.ts";
import { AppFrame } from "./AppFrame.tsx";

type Sharing = { state: "idle" } | { state: "busy" } | { state: "confirm"; message: string } | { state: "shared"; url: string } | { state: "error"; message: string };

/**
 * A live page the mate wrote, in the reply: the page itself, sized to its content, with a quiet
 * toolbar on hover: Point (pick parts of it to ask about), Share, open beside the chat, Full
 * screen. Selecting text in it offers to quote it. The page draws its own heading, so the card
 * adds none.
 */
export function AppPageCard({ card }: { card: Extract<Card, { type: "appPage" }> }) {
  const openApp = use(OpenAppContext);
  const quote = use(AppQuoteContext);
  const { getToken } = useAuth();
  const [full, setFull] = useState(false);
  const [pointing, setPointing] = useState(false);
  const [selected, setSelected] = useState("");
  const [sharing, setSharing] = useState<Sharing>({ state: "idle" });

  const share = async (confirmed: boolean) => {
    setSharing({ state: "busy" });
    try {
      const reply = await sharePage(() => getToken(), card.pageId, confirmed);
      if (reply.status === "confirm") return setSharing({ state: "confirm", message: reply.message });
      await navigator.clipboard.writeText(reply.url).catch(() => {});
      setSharing({ state: "shared", url: reply.url });
    } catch (cause) {
      setSharing({ state: "error", message: cause instanceof Error ? cause.message : "Couldn’t share the page." });
    }
  };
  const quoteText = (text: string) => quote?.({ page: card.title, text });

  return (
    <div className="group/app relative w-full">
      <AppFrame
        pageId={card.pageId}
        title={card.title}
        height={card.height}
        pointing={pointing}
        onPointEnded={() => setPointing(false)}
        onPicked={quoteText}
        onSelected={setSelected}
      />
      <div
        className={cn(
          "absolute top-2 right-2 flex gap-1 rounded-lg border border-line bg-raised/90 p-0.5 shadow-sm backdrop-blur transition-opacity duration-150 group-hover/app:opacity-100 focus-within:opacity-100",
          pointing ? "opacity-100" : "opacity-0",
        )}
      >
        {quote && (
          <Button size="icon-xs" variant={pointing ? "secondary" : "ghost-muted"} icon="hand" aria-label={pointing ? "Stop pointing" : "Point at part of the page"} aria-pressed={pointing} onClick={() => setPointing(!pointing)} />
        )}
        <Button size="icon-xs" variant="ghost-muted" icon="share" aria-label="Share" disabled={sharing.state === "busy"} onClick={() => void share(false)} />
        {openApp && <Button size="icon-xs" variant="ghost-muted" icon="panel" aria-label="Open beside the chat" onClick={() => openApp({ pageId: card.pageId, title: card.title })} />}
        <Button size="icon-xs" variant="ghost-muted" icon="expand" aria-label="Full screen" onClick={() => setFull(true)} />
      </div>
      {quote && selected && !pointing && (
        <Button size="xs" variant="secondary" icon="reply" className="absolute right-2 bottom-2 shadow-md" onClick={() => quoteText(selected)}>
          Quote
        </Button>
      )}
      {pointing && <p className="mt-1.5 px-0.5 text-xs text-ink-soft">Click a part of the page to ask about it. Esc when you’re done.</p>}
      {sharing.state === "shared" && (
        <p className="mt-1.5 flex min-w-0 items-center gap-1.5 px-0.5 text-xs text-ink-soft">
          Link copied:
          <a href={sharing.url} target="_blank" rel="noreferrer" className="truncate text-brand hover:underline">
            {sharing.url}
          </a>
        </p>
      )}
      {sharing.state === "error" && <p className="mt-1.5 px-0.5 text-xs text-danger-ink">{sharing.message}</p>}
      {sharing.state === "confirm" && (
        <Dialog open onOpenChange={(open) => !open && setSharing({ state: "idle" })} title="Share this page?" description={sharing.message}>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSharing({ state: "idle" })}>
              Not now
            </Button>
            <Button size="sm" onClick={() => void share(true)}>
              Share anyway
            </Button>
          </div>
        </Dialog>
      )}
      {full && (
        <Dialog open onOpenChange={(open) => !open && setFull(false)} title={card.title} className="h-[calc(100dvh-3rem)] w-[calc(100vw-3rem)]">
          <div className="-mx-5 -mb-5 h-[calc(100dvh-9rem)]">
            <AppFrame pageId={card.pageId} title={card.title} fill />
          </div>
        </Dialog>
      )}
    </div>
  );
}
