import { useEffect, useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Dialog } from "../components/ui/Dialog.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { useMoments, type Moment } from "./data.ts";

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function RecallDialog({
  open,
  onOpenChange,
  onRecall,
  onSource,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRecall: (moment: Moment) => void;
  onSource: (chatId: string) => Promise<void>;
}) {
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 250);
    return () => clearTimeout(timer);
  }, [input]);
  const moments = useMoments(query, open);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Recall"
      description="Find an earlier moment and pick it up with your mate."
      className="w-[min(42rem,calc(100vw-2rem))]"
    >
      <div className="mb-4 flex items-center gap-2 rounded-control bg-soft px-3">
        <Icon name="search" size={16} className="text-ink-soft" />
        <input

          type="search"
          aria-label="Search earlier conversations"
          placeholder="What were we talking about?"
          maxLength={200}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
        />
      </div>
      {sourceError && <p role="alert" className="mb-3 text-sm text-danger-ink">{sourceError}</p>}
      {moments.isPending ? (
        <div aria-label="Looking back" className="h-24 animate-pulse rounded-surface bg-soft" />
      ) : moments.error ? (
        <p role="alert" className="text-sm text-danger-ink">
          {moments.error.message}{" "}
          <Button variant="ghost" size="xs" onClick={() => void moments.refetch()}>
            Try again
          </Button>
        </p>
      ) : !moments.data?.length ? (
        <p className="py-8 text-center text-sm text-ink-soft">
          {query ? "No earlier messages match that. Try a name or a few different words." : "Your conversations will be here as you talk."}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {moments.data.map((moment) => (
            <li key={`${moment.chatId}:${moment.id}`} className="rounded-surface px-4 py-3 hover:bg-hover-fill">
              <p className="text-xs text-ink-soft">
                {DATE.format(new Date(moment.createdAt))} · {moment.role === "user" ? "You" : moment.title}
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 select-text">{moment.text}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    onOpenChange(false);
                    onRecall(moment);
                  }}
                >
                  Pick this up
                </Button>
                <Button
                  size="xs"
                  variant="ghost-muted"
                  disabled={opening}
                  onClick={async () => {
                    setOpening(true);
                    setSourceError(null);
                    try {
                      await onSource(moment.chatId);
                      onOpenChange(false);
                    } catch (cause) {
                      setSourceError(cause instanceof Error ? cause.message : "Couldn’t open that conversation.");
                    } finally { setOpening(false); }
                  }}
                >
                  Open conversation
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
