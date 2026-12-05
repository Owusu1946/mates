import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Tooltip } from "../components/ui/Tooltip.tsx";
import type { Chat, Mate } from "../data/sampleCrew.ts";
import { cn } from "../lib/utils.ts";
import { MateAvatar } from "./MateAvatar.tsx";

const STATUS_TEXT = { idle: null, listening: "Listening…", thinking: "Thinking…", working: "Working", happy: null, waiting: "Waiting on you" } as const;

export type SidePanel = "call" | "computer" | "page" | "app" | null;

type ChatHeaderProps = {
  chat: Chat;
  lead: Mate;
  mates: Mate[];
  side: SidePanel;
  /** A call is live (here or in another chat). */
  inCall: boolean;
  /** The mate's computer is doing something. */
  computerBusy: boolean;
  onCall: () => void;
  onComputer: () => void;
  /** Edit the mate, or the group. */
  onEdit: () => void;
};

/** The chat's name and what its mate is up to, with Call and Computer on the right. */
export function ChatHeader({ chat, lead, mates, side, inCall, computerBusy, onCall, onComputer, onEdit }: ChatHeaderProps) {
  const status = STATUS_TEXT[lead.status] ?? lead.role;
  const subtitle = chat.kind === "group" ? mates.map((mate) => mate.name).join(", ") : chat.kind === "thread" ? `${lead.name} · ${status}` : status;
  return (
    <header className="workspace-page-header relative flex h-13 shrink-0 items-center gap-2.5 px-6">
      <Tooltip side="bottom" content={chat.kind === "group" ? "Edit group" : `Edit ${lead.name}`}>
        <button type="button" onClick={onEdit} aria-label={chat.kind === "group" ? "Edit group" : `Edit ${lead.name}`} className="group flex min-w-0 items-center gap-2.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-brand">
          {chat.kind !== "group" ? <MateAvatar mate={lead} size={36} /> : (
            <span className="flex shrink-0 -space-x-1.5">
              {mates.slice(0, 3).map((mate) => <MateAvatar key={mate.id} mate={{ ...mate, status: "idle" }} size={24} />)}
            </span>
          )}
          <span className="flex min-w-0 flex-col gap-0.5">
            <span role="heading" aria-level={2} className="truncate text-sm leading-5 font-semibold">{chat.title}</span>
            <span className="truncate text-xs leading-4 text-ink-soft">{subtitle}</span>
          </span>
          <Icon name="edit" size={12} className="shrink-0 text-ink-soft opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
        </button>
      </Tooltip>
      <span className="min-w-0 flex-1" />
      <Tooltip side="bottom" content={inCall ? "Back to the call" : chat.kind === "group" ? `Call ${chat.title}` : `Call ${lead.name}`}>
        <Button variant={side === "call" ? "secondary" : "ghost-muted"} size="icon-sm" icon="phone" aria-label="Call" aria-pressed={side === "call"} onClick={onCall} className={cn(inCall && "text-ok-ink")} />
      </Tooltip>
      <Tooltip side="bottom" content="Your computer">
        <span className="relative">
          <Button variant={side === "computer" ? "secondary" : "ghost-muted"} size="icon-sm" icon="monitor" aria-label="Computer" aria-pressed={side === "computer"} onClick={onComputer} />
          {computerBusy && <span className="status-pulse pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-ok" />}
        </span>
      </Tooltip>
    </header>
  );
}
