import { memo, use, useState } from "react";
import { AppLogo } from "../components/AppLogo.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import type { Mate, Message } from "../data/sampleCrew.ts";
import type { Card } from "../data/sampleCrew.ts";
import type { CardAction } from "./cards/cardAnswers.logic.ts";
import { MessageCard } from "./cards/MessageCard.tsx";
import { RunLinesContext } from "./runLines.logic.ts";
import { sourcesOf } from "./citations.logic.ts";
import { SentAttachment } from "./SentAttachment.tsx";
import { MarkdownText } from "./MarkdownText.tsx";
import { MateAvatar } from "./MateAvatar.tsx";
import { MessageActions, type RowActions } from "./MessageActions.tsx";
import { ReplyQuote } from "./ReplyQuote.tsx";

type MessageRowProps = {
  message: Message;
  mate?: Mate;
  showAuthor: boolean;
  onAnswer: (messageId: string, state: "allowed" | "skipped") => void;
  onCard?: (messageId: string, card: Card, index: number) => void;
  onCardAction?: (message: Message, index: number, action: CardAction) => void;
  actions?: RowActions;
  mateOf?: (author: string) => Mate | undefined;
  onEdit?: (message: Message, text: string) => void;
};

function cardsIn(message: Message, place: "before" | "after", runLines: Map<string, string>) {
  const cards = (message.cards ?? (message.card ? [message.card] : []))
    .map((card, index) => ({ card, index }))
    // A run's line shows once, on the latest message about it.
    .filter(({ card }) => card.type !== "run" || (runLines.get(card.runId) ?? message.id) === message.id);
  const before = (card: Card) => card.type === "activity" || card.type === "consult";
  if (place === "before") return cards.filter(({ card }) => before(card));
  return [...cards.filter(({ card }) => !before(card) && card.type !== "sources"), ...cards.filter(({ card }) => card.type === "sources")];
}

export function jumpToMessage(id: string) {
  const element = document.getElementById(`message-${id}`);
  if (!element) return;
  element.scrollIntoView({ behavior: "smooth", block: "center" });
  element.dataset.flash = "";
  setTimeout(() => delete element.dataset.flash, 1200);
}

export const MessageRow = memo(function MessageRow({ message, mate, showAuthor, onAnswer, onCard, onCardAction, actions, mateOf, onEdit }: MessageRowProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const runLines = use(RunLinesContext);
  const mine = message.author === "me";
  const rowActions = actions && {
    ...actions,
    onAction: (target: Message, action: Parameters<RowActions["onAction"]>[1]) => (action.type === "edit" ? setEditing(target.text) : actions.onAction(target, action)),
  };
  const save = () => {
    if (editing?.trim() && editing.trim() !== message.text) onEdit?.(message, editing);
    setEditing(null);
  };

  return (
    <>
      {message.day && (
        <div className="flex items-center gap-3 py-2 text-2xs font-medium text-ink-soft" role="separator">
          <span className="h-px flex-1 bg-line" />
          {message.day}
          <span className="h-px flex-1 bg-line" />
        </div>
      )}
      <div id={`message-${message.id}`} className={`group/message message-flash -mx-2 rounded-xl px-2 ${message.live ? "" : "[content-visibility:auto] [contain-intrinsic-size:auto_6rem]"}`}>
        {mine ? (
          <div className="flex flex-col items-end gap-1.5">
            {message.tags && (
              <ul className="flex max-w-[80%] flex-wrap justify-end gap-1" aria-label="Mentioned">
                {message.tags.map((tag) => {
                  const tagged = tag.kind === "mate" ? mateOf?.(tag.id) : undefined;
                  return (
                    <li key={`${tag.kind}:${tag.id}`} className="flex h-6 items-center gap-1 rounded-full border border-line bg-raised ps-1 pe-2 text-2xs font-medium text-ink-soft">
                      {tagged ? <MateAvatar mate={{ ...tagged, status: "idle" }} size={16} still /> : tag.kind === "app" ? <AppLogo name={tag.label} slug={tag.id} size={16} /> : <Icon name={tag.kind === "web" ? "globe" : "users"} size={12} className="ms-0.5" />}
                      {tag.label}
                    </li>
                  );
                })}
              </ul>
            )}
            {message.files && (
              <ul className="flex max-w-[80%] flex-wrap justify-end gap-1.5" aria-label="Files">
                {message.files.map((file, index) =>
                  file.id ? (
                    <li key={file.id}>
                      <SentAttachment id={file.id} />
                    </li>
                  ) : (
                    <li key={`${file.name}-${index}`} className="flex h-8 max-w-56 items-center gap-1.5 rounded-lg border border-line bg-raised px-2 text-xs">
                      <Icon name="file" size={14} className={file.kind === "pdf" ? "text-danger-ink" : "text-ink-soft"} />
                      <span className="truncate">{file.name}</span>
                    </li>
                  ),
                )}
              </ul>
            )}
            {editing !== null ? (
              <div className="flex w-[80%] flex-col gap-2 rounded-2xl border border-brand bg-raised p-2">
                <textarea
                  autoFocus
                  aria-label="Edit your message"
                  value={editing}
                  onFocus={(event) => event.currentTarget.setSelectionRange(editing.length, editing.length)}
                  onChange={(event) => setEditing(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      save();
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      setEditing(null);
                    }
                  }}
                  className="w-full resize-none bg-transparent px-2 py-1 leading-relaxed outline-none field-sizing-content"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <span className="me-auto px-2 text-2xs text-ink-soft">Your mate will answer again from here.</span>
                  <Button size="xs" variant="ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                  <Button size="xs" disabled={!editing.trim()} onClick={save}>
                    Send
                  </Button>
                </div>
              </div>
            ) : (
              message.text && (
                <div className={`max-w-[80%] rounded-2xl bg-bubble px-4 py-2.5 ${message.replyTo ? "min-w-60 pt-2" : ""} ${message.failed ? "opacity-70 ring-1 ring-danger/40" : ""}`}>
                  {message.replyTo && (
                    <div className="mb-1 w-0 min-w-full">
                      <ReplyQuote
                        quote={message.replyTo}
                        mate={mateOf?.(message.replyTo.author)}
                        name={mateOf?.(message.replyTo.author)?.name ?? "You"}
                        onClick={() => jumpToMessage(message.replyTo!.id)}
                      />
                    </div>
                  )}
                  <MarkdownText text={message.text} breaks />
                </div>
              )
            )}
            {message.failed ? (
              <p className="flex items-center gap-1.5 text-xs text-danger-ink" role="status">
                <Icon name="alert" size={13} />
                {message.failedReason ? `Didn't send: ${message.failedReason}` : "Didn't send."}
                <Button size="xs" variant="link" disabled={actions?.busy} onClick={() => actions?.onAction(message, { type: "retry" })}>
                  Try again
                </Button>
              </p>
            ) : (
              editing === null && (message.edited || message.pinned || rowActions) && (
                <div className="flex items-center gap-2">
                  {message.pinned && !rowActions && <Icon name="pin" size={12} className="text-brand" />}
                  {message.edited && <span className="text-2xs text-ink-soft">Edited</span>}
                  {rowActions && <MessageActions message={message} actions={rowActions} mine />}
                </div>
              )
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {showAuthor && mate && (
              <div className="flex items-center gap-2 text-xs font-medium">
                <MateAvatar mate={mate} size={18} />
                {mate.name}
              </div>
            )}
            {cardsIn(message, "before", runLines).map(({ card, index }) => (
              <MessageCard key={index} card={card} authorId={message.author} onAnswer={(state) => onAnswer(message.id, state)} onChange={(next) => onCard?.(message.id, next, index)} onAction={(action) => onCardAction?.(message, index, action)} status={message.cardStatuses?.[index]} />
            ))}
            {message.text && <MarkdownText text={message.text} sources={sourcesOf(message.cards)} />}
            {cardsIn(message, "after", runLines).map(({ card, index }) => (
              <MessageCard key={index} card={card} authorId={message.author} onAnswer={(state) => onAnswer(message.id, state)} onChange={(next) => onCard?.(message.id, next, index)} onAction={(action) => onCardAction?.(message, index, action)} status={message.cardStatuses?.[index]} />
            ))}
            {(rowActions || message.pinned) && (
              <div className="-ms-1.5 -mt-1 flex items-center gap-1">
                {message.pinned && !rowActions && <Icon name="pin" size={12} className="ms-1.5 text-brand" />}
                {rowActions && <MessageActions message={message} actions={rowActions} mine={false} />}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}, sameRow);

function sameRow(before: MessageRowProps, after: MessageRowProps) {
  const a = before.actions;
  const b = after.actions;
  const sameActions = a === b || (!!a && !!b && a.onAction === b.onAction && a.replyable === b.replyable && a.regenerable === b.regenerable && a.latest === b.latest && a.busy === b.busy);
  return (
    sameActions &&
    before.message === after.message &&
    before.mate === after.mate &&
    before.showAuthor === after.showAuthor &&
    before.onAnswer === after.onAnswer &&
    before.onCard === after.onCard &&
    before.onCardAction === after.onCardAction &&
    before.mateOf === after.mateOf &&
    before.onEdit === after.onEdit
  );
}
