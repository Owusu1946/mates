import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Menu, MenuItem } from "../components/ui/Menu.tsx";
import { useCompactLayout } from "../hooks/useCompactLayout.ts";
import { Tooltip } from "../components/ui/Tooltip.tsx";
import type { Chat, Mate } from "../data/sampleCrew.ts";
import { cn } from "../lib/utils.ts";
import { MateAvatar } from "./MateAvatar.tsx";

const STATUS_TEXT = {
  idle: null,
  listening: "Listening…",
  thinking: "Thinking…",
  working: "Working",
  happy: null,
  waiting: "Waiting on you",
} as const;

export type SidePanel = "call" | "computer" | "page" | "app" | "preview" | null;

type ChatHeaderProps = {
  personal?: boolean;
  onFind: () => void;
  onRecall?: () => void;
  onChangeSubject?: () => void;
  chat: Chat;
  lead: Mate;
  mates: Mate[];
  side: SidePanel;
  inCall: boolean;
  computerBusy: boolean;
  onCall: () => void;
  onComputer: () => void;
  onEdit: () => void;
};

export function ChatHeader({
  personal = false,
  onFind,
  onRecall,
  onChangeSubject,
  chat,
  lead,
  mates,
  side,
  inCall,
  computerBusy,
  onCall,
  onComputer,
  onEdit,
}: ChatHeaderProps) {
  const compact = useCompactLayout();
  const status = STATUS_TEXT[lead.status] ?? (personal ? "Your mate" : lead.role);
  const subtitle =
    chat.kind === "group" ? mates.map((mate) => mate.name).join(", ") : chat.kind === "thread" ? `${lead.name} · ${status}` : status;
  return (
    <header className="workspace-page-header relative flex h-13 shrink-0 items-center gap-2.5 px-6">
      <Tooltip side="bottom" content={chat.kind === "group" ? "Edit group" : `Edit ${lead.name}`}>
        <button
          type="button"
          onClick={onEdit}
          aria-label={chat.kind === "group" ? "Edit group" : `Edit ${lead.name}`}
          className="group flex min-w-0 max-[700px]:flex-1 items-center gap-2.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {chat.kind !== "group" ? (
            <MateAvatar mate={lead} size={36} />
          ) : (
            <span className="flex shrink-0 -space-x-1.5">
              {mates.slice(0, 3).map((mate) => (
                <MateAvatar key={mate.id} mate={{ ...mate, status: "idle" }} size={24} />
              ))}
            </span>
          )}
          <span className="flex min-w-0 flex-col gap-0.5">
            <span role="heading" aria-level={2} className="truncate text-sm leading-5 font-semibold">
              {chat.title}
            </span>
            <span className="truncate text-xs leading-4 text-ink-soft">{subtitle}</span>
          </span>
          <Icon
            name="edit"
            size={12}
            className="shrink-0 max-[700px]:hidden text-ink-soft opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          />
        </button>
      </Tooltip>
      <span className="min-w-0 flex-1 max-[700px]:hidden" />
      {compact ? (
        <Menu align="end" trigger={<Button variant="ghost-muted" size="icon-sm" icon="more" aria-label="Conversation actions" />}>
          <MenuItem icon="search" onClick={onFind}>Find in conversation</MenuItem>
          {personal && (
            <MenuItem icon="search" onClick={onRecall}>
              Recall an earlier moment
            </MenuItem>
          )}
          {personal && (
            <MenuItem icon="compose" onClick={onChangeSubject}>
              Leave this subject aside
            </MenuItem>
          )}
          <MenuItem icon="phone" onClick={onCall}>
            {inCall ? "Back to the call" : `Call ${chat.kind === "group" ? chat.title : lead.name}`}
          </MenuItem>
          <MenuItem icon="monitor" onClick={onComputer}>
            {computerBusy ? "Computer · working" : "Your computer"}
          </MenuItem>
        </Menu>
      ) : (
        <>
          {" "}
          {personal && (
            <>
              <Tooltip side="bottom" content="Recall an earlier moment">
                <Button variant="ghost-muted" size="icon-sm" icon="search" aria-label="Recall an earlier moment" onClick={onRecall} />
              </Tooltip>
              <Tooltip side="bottom" content="Leave this subject aside">
                <Button
                  variant="ghost-muted"
                  size="icon-sm"
                  icon="compose"
                  aria-label="Leave this subject aside"
                  onClick={onChangeSubject}
                />
              </Tooltip>
            </>
          )}
          <Tooltip side="bottom" content={inCall ? "Back to the call" : chat.kind === "group" ? `Call ${chat.title}` : `Call ${lead.name}`}>
            <Button
              variant={side === "call" ? "secondary" : "ghost-muted"}
              size="icon-sm"
              icon="phone"
              aria-label="Call"
              aria-pressed={side === "call"}
              onClick={onCall}
              className={cn(inCall && "text-ok-ink")}
            />
          </Tooltip>
          <Tooltip side="bottom" content="Your computer">
            <span className="relative">
              <Button
                variant={side === "computer" ? "secondary" : "ghost-muted"}
                size="icon-sm"
                icon="monitor"
                aria-label="Computer"
                aria-pressed={side === "computer"}
                onClick={onComputer}
              />
              {computerBusy && <span className="status-pulse pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-ok" />}
            </span>
          </Tooltip>
        </>
      )}
    </header>
  );
}
