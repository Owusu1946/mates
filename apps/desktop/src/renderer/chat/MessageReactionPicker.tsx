import { Popover } from "@base-ui/react/popover";
import { useState } from "react";
import { MESSAGE_REACTIONS } from "@expojet/api-contract/message-reactions";
import { Button } from "../components/ui/Button.tsx";
import type { Message } from "../data/sampleCrew.ts";
import { cn } from "../lib/utils.ts";
import type { RowActions } from "./MessageActions.tsx";

export function MessageReactionPicker({
  message,
  actions,
  mine,
  badge = false,
  className,
}: {
  message: Message;
  actions: RowActions;
  mine: boolean;
  badge?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const groups = MESSAGE_REACTIONS.map((option) => ({
    ...option,
    count: message.reactions?.filter((reaction) => reaction.emoji === option.emoji).length ?? 0,
    selected: message.reactions?.some((reaction) => reaction.emoji === option.emoji && reaction.mine) ?? false,
  }));
  const present = groups.filter((group) => group.count > 0);
  if (badge !== present.length > 0) return null;
  const summary = present.map(({ label, count }) => `${label}: ${count}`).join(", ");
  const visible = present.length > 3 ? present.slice(0, 3) : present;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          badge ? (
            <button
              type="button"
              aria-label={`Message reactions. ${summary}. Choose your reaction`}
              disabled={actions.reactionsPending}
              className={cn(
                "message-reaction-badge absolute -top-3 z-1 inline-flex h-6 items-center gap-1 rounded-full border border-line bg-raised px-1.5 text-sm text-ink outline-none ring-2 ring-canvas hover:bg-hover-fill focus-visible:ring-brand disabled:opacity-60",
                mine ? "left-2" : "right-2",
                className,
              )}
            >
              {visible.map(({ emoji, count, selected }) => (
                <span key={emoji} className={cn("inline-flex items-center gap-0.5 rounded-full px-0.5", selected && "bg-hover-fill")}>
                  <span aria-hidden="true">{emoji}</span>
                  {count > 1 && (
                    <span aria-hidden="true" className="text-[10px] font-semibold tabular-nums">
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </span>
              ))}
              {present.length > visible.length && (
                <span aria-hidden="true" className="text-[10px] font-medium">
                  +{present.length - visible.length}
                </span>
              )}
            </button>
          ) : (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              icon="react"
              aria-label="React to message"
              disabled={actions.reactionsPending}
              className={className}
            />
          )
        }
      />
      <Popover.Portal>
        <Popover.Positioner side="top" align={mine ? "start" : "end"} sideOffset={8} className="z-50 outline-none">
          <Popover.Popup
            aria-label="Message reactions"
            className="motion-popover flex origin-(--transform-origin) rounded-full border border-line bg-raised p-1 text-ink outline-none"
          >
            {groups.map(({ emoji, label, count, selected }) => (
              <button
                key={emoji}
                type="button"
                aria-label={`${label}${count ? `, ${count} ${count === 1 ? "reaction" : "reactions"}` : ""}`}
                aria-pressed={selected}
                disabled={actions.reactionsPending}
                className="relative flex size-11 shrink-0 items-center justify-center rounded-full text-xl outline-none hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand aria-pressed:bg-soft disabled:opacity-50"
                onClick={() => {
                  actions.onAction(message, { type: "react", emoji });
                  setOpen(false);
                }}
              >
                <span aria-hidden="true">{emoji}</span>
                {count > 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0.5 bottom-0 rounded-full bg-raised px-1 text-[10px] leading-4 font-semibold tabular-nums"
                  >
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
