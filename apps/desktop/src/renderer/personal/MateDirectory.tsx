import { useEffect, useRef, useState } from "react";
import { MateAvatar } from "../chat/MateAvatar.tsx";
import { Button } from "../components/ui/Button.tsx";
import { useCompactLayout } from "../hooks/useCompactLayout.ts";
import { Icon } from "../components/ui/Icon.tsx";
import type { Chat, Mate } from "../data/sampleCrew.ts";

export function MateDirectory({
  onBack,
  selectedId,
  unread,
  chats,
  mates,
  leadChatId,
  onSelect,
  onCreate,
}: {
  onBack: () => void;
  selectedId?: string;
  unread: Record<string, boolean>;
  chats: Chat[];
  mates: Record<string, Mate>;
  leadChatId: string;
  onSelect: (id: string) => void;
  onCreate: (kind: "mate" | "group") => void;
}) {
  const [search, setSearch] = useState("");
  const compact = useCompactLayout();
  const searchRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    (compact ? backRef.current : searchRef.current)?.focus();
  }, [compact]);
  const rows = chats.filter(
    (chat) =>
      chat.id !== leadChatId &&
      `${chat.title} ${chat.preview} ${mates[chat.leadId]?.role ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <nav
      aria-label="Other mates"
      className="absolute inset-0 flex min-h-0 flex-col bg-rail pt-13"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onBack();
        }
      }}
    >
      <div className="flex h-14 shrink-0 items-center gap-2 px-2">
        <button
          ref={backRef}
          type="button"
          aria-label="Back to main navigation"
          onClick={onBack}
          className="flex size-11 shrink-0 items-center justify-center rounded-full outline-none hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Icon name="arrowLeft" />
        </button>
        <h2 className="text-sm font-semibold">Other mates</h2>
      </div>
      <div className="px-3 pb-3">
        <input
          ref={searchRef}
          aria-label="Find a mate or conversation"
          placeholder="Find a mate or conversation"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="h-10 w-full rounded-control bg-soft px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {rows.length ? (
          <div className="flex flex-col gap-1">
            {rows.map((chat) => (
              <button
                type="button"
                key={chat.id}
                onClick={() => {
                  onSelect(chat.id);
                }}
                aria-current={chat.id === selectedId ? "page" : undefined}
                className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left outline-none hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-brand aria-[current=page]:bg-rail-selected"
              >
                {mates[chat.leadId] ? <MateAvatar mate={mates[chat.leadId]!} size={32} /> : <Icon name="message" size={24} />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{chat.title}</span>
                  <span className="block truncate text-xs text-ink-soft">
                    {chat.kind === "group" ? "Group" : chat.kind === "thread" ? "Earlier conversation" : mates[chat.leadId]?.role}
                  </span>
                </span>
                {unread[chat.id] && <span className="size-2 shrink-0 rounded-full bg-ink" aria-label="Unread" />}
              </button>
            ))}
          </div>
        ) : (
          <p className="px-3 py-6 text-sm leading-6 text-ink-soft">
            {search ? "No matches. Try another name." : "Your main mate can help with anything. Add a specialist when you need one."}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t border-line p-3">
        <Button
          variant="outline"
          size="sm"
          icon="plus"
          onClick={() => {
            onCreate("mate");
          }}
        >
          Add a mate
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon="users"
          onClick={() => {
            onCreate("group");
          }}
        >
          Create a group
        </Button>
      </div>
    </nav>
  );
}
