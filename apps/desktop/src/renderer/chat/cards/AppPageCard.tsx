import { use, useState } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { Dialog } from "../../components/ui/Dialog.tsx";
import type { Card } from "../../data/sampleCrew.ts";
import { OpenAppContext } from "../appPages.ts";
import { AppFrame } from "./AppFrame.tsx";

/**
 * A live page the mate wrote, in the reply: the page itself, sized to its content, with a quiet
 * toolbar on hover to open it beside the chat or full screen. The page draws its own heading, so
 * the card adds none.
 */
export function AppPageCard({ card }: { card: Extract<Card, { type: "appPage" }> }) {
  const openApp = use(OpenAppContext);
  const [full, setFull] = useState(false);
  return (
    <div className="group/app relative w-full">
      <AppFrame pageId={card.pageId} title={card.title} height={card.height} />
      <div className="absolute top-2 right-2 flex gap-1 rounded-lg border border-line bg-raised/90 p-0.5 opacity-0 shadow-sm backdrop-blur transition-opacity duration-150 group-hover/app:opacity-100 focus-within:opacity-100">
        {openApp && <Button size="icon-xs" variant="ghost-muted" icon="panel" aria-label="Open beside the chat" onClick={() => openApp({ pageId: card.pageId, title: card.title })} />}
        <Button size="icon-xs" variant="ghost-muted" icon="expand" aria-label="Full screen" onClick={() => setFull(true)} />
      </div>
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
