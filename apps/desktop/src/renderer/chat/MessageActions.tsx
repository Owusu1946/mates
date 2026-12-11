import { useEffect, useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon, type IconName } from "../components/ui/Icon.tsx";
import { Popover } from "@base-ui/react/popover";
import { MESSAGE_REACTIONS, type MessageReaction } from "@expojet/api-contract/message-reactions";
import { Tooltip } from "../components/ui/Tooltip.tsx";
import type { Message } from "../data/sampleCrew.ts";
import { cn } from "../lib/utils.ts";

export type MessageAction =
  | { type: "reply" }
  | { type: "pin" }
  | { type: "react"; emoji: MessageReaction }
  | { type: "version"; index: number }
  | { type: "retry" };

export type RowActions = {
  onAction: (message: Message, action: MessageAction) => void;
  replyable: boolean;
  reactionsPending: boolean;
  latest: boolean;
  busy: boolean;
};

const REVEAL = "message-action-reveal opacity-0 transition-opacity duration-150 group-focus-within/message:opacity-100 group-hover/message:opacity-100";

function Action({ icon, label, onClick, active = false, disabled = false, className }: { icon: IconName; label: string; onClick: () => void; active?: boolean; disabled?: boolean; className?: string }) {
  return (
    <Tooltip side="top" content={label}>
      <Button size="icon-xs" variant="ghost-muted" aria-label={label} aria-pressed={active || undefined} disabled={disabled} onClick={onClick} className={cn(className, active && "text-ink [&_svg]:text-brand")}>
        <Icon name={icon} />
      </Button>
    </Tooltip>
  );
}

export function MessageActions({ message, actions, mine }: { message: Message; actions: RowActions; mine: boolean }) {
  const [copied, setCopied] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);

  const act = (action: MessageAction) => actions.onAction(message, action);
  const versions = message.versions ?? [];
  const version = message.version ?? versions.length - 1;
  const hasText = message.text.trim().length > 0;
  const reveal = actions.latest && !mine ? undefined : REVEAL;

  return (
    <div className="flex flex-wrap items-center gap-0.5">
      {MESSAGE_REACTIONS.filter(({ emoji }) => message.reactions?.includes(emoji)).map(({ emoji, label }) => (
        <Button key={emoji} size="xs" variant="secondary" className="min-w-8 px-2 text-base" aria-label={`Remove ${label.toLowerCase()} reaction`} aria-pressed disabled={actions.reactionsPending} onClick={() => act({ type: "react", emoji })}>
          <span aria-hidden="true">{emoji}</span>
        </Button>
      ))}
      {mine && <Action icon="pin" label={message.pinned ? "Unpin" : "Pin"} active={message.pinned} className={message.pinned ? undefined : reveal} onClick={() => act({ type: "pin" })} />}
      {!mine && versions.length > 1 && (
        <span className={cn("me-1 flex items-center text-2xs text-ink-soft tabular-nums", reveal)}>
          <Button size="icon-xs" variant="ghost-muted" aria-label="Previous version" disabled={version === 0 || actions.busy} onClick={() => act({ type: "version", index: version - 1 })}>
            <Icon name="chevronLeft" />
          </Button>
          {version + 1}/{versions.length}
          <Button size="icon-xs" variant="ghost-muted" aria-label="Next version" disabled={version === versions.length - 1 || actions.busy} onClick={() => act({ type: "version", index: version + 1 })}>
            <Icon name="chevronRight" />
          </Button>
        </span>
      )}
      {hasText && (
        <Action
          icon={copied ? "check" : "copy"}
          label={copied ? "Copied" : "Copy"}
          className={copied ? undefined : reveal}
          onClick={() => void navigator.clipboard.writeText(message.text).then(() => setCopied(true))}
        />
      )}
      {!mine && actions.replyable && hasText && <Action icon="reply" label="Reply" className={reveal} onClick={() => act({ type: "reply" })} />}
      {!mine && <Action icon="pin" label={message.pinned ? "Unpin" : "Pin"} active={message.pinned} className={message.pinned ? undefined : reveal} onClick={() => act({ type: "pin" })} />}
      {hasText && (
        <Popover.Root open={pickerOpen} onOpenChange={setPickerOpen}>
          <Popover.Trigger render={<Button size="icon-xs" variant="ghost-muted" icon="react" aria-label="React to message" disabled={actions.reactionsPending} className={reveal} />} />
          <Popover.Portal>
            <Popover.Positioner side="top" align={mine ? "end" : "start"} sideOffset={6} className="z-50 outline-none">
              <Popover.Popup aria-label="Message reactions" className="motion-popover flex origin-(--transform-origin) rounded-full border border-line bg-raised p-1 text-ink outline-none">
                {MESSAGE_REACTIONS.map(({ emoji, label }) => (
                  <button key={emoji} type="button" aria-label={label} aria-pressed={message.reactions?.includes(emoji) ?? false} disabled={actions.reactionsPending} className="flex size-11 items-center justify-center rounded-full text-xl outline-none hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand aria-pressed:bg-soft disabled:opacity-50" onClick={() => {
                    act({ type: "react", emoji });
                    setPickerOpen(false);
                  }}>
                    <span aria-hidden="true">{emoji}</span>
                  </button>
                ))}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  );
}
