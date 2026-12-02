import { use, useState } from "react";
import { useAuth } from "../../auth/account.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Dialog } from "../../components/ui/Dialog.tsx";
import type { Card } from "../../data/sampleCrew.ts";
import { cn } from "../../lib/utils.ts";
import { sharePage } from "../../remote/pages.ts";
import { AppQuoteContext, OpenAppContext } from "../appPages.ts";
import { Icon } from "../../components/ui/Icon.tsx";
import { AppFrame } from "./AppFrame.tsx";
import { PageDraft } from "./PageDraft.tsx";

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

  // Being written: the page draws itself from its draft, then this card becomes the page.
  if (card.status === "writing" && card.draftId) return <PageDraft draftId={card.draftId} title={card.title} height={card.height} />;
  if (card.status === "failed" || !card.pageId)
    return (
      <p className="flex items-center gap-2 rounded-xl border border-line px-3.5 py-3 text-sm text-ink-soft">
        <Icon name="alert" size={15} className="shrink-0 text-danger-ink" />
        {card.error ?? "The page couldn’t be made."}
      </p>
    );

  return (
    <div className={cn("group/app relative w-full animate-fade", card.status === "editing" && "[&_iframe]:opacity-60")}>
      {card.status === "editing" && (
        <div className="absolute inset-x-0 top-0 z-10 flex h-0.5 overflow-hidden rounded-t-xl">
          <span className="absolute inset-y-0 w-1/3 animate-[page-load_1.1s_ease-in-out_infinite] bg-brand" />
        </div>
      )}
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
      {card.status === "editing" && <p className="mt-1.5 px-0.5 text-xs text-ink-soft"><span className="live-shine">Updating {card.title}…</span></p>}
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
