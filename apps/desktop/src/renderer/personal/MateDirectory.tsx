import { useState } from "react";
import { MateAvatar } from "../chat/MateAvatar.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Dialog } from "../components/ui/Dialog.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import type { Chat, Mate } from "../data/sampleCrew.ts";

export function MateDirectory({
  open,
  onOpenChange,
  chats,
  mates,
  leadChatId,
  onSelect,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chats: Chat[];
  mates: Record<string, Mate>;
  leadChatId: string;
  onSelect: (id: string) => void;
  onCreate: (kind: "mate" | "group") => void;
}) {
  const [search, setSearch] = useState("");
  const rows = chats.filter(
    (chat) =>
      chat.id !== leadChatId &&
      `${chat.title} ${chat.preview} ${mates[chat.leadId]?.role ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Your mates"
      description="Talk directly, or bring a specialist into your main conversation."
    >
      <input
        autoFocus
        aria-label="Find a mate or conversation"
        placeholder="Find a mate or conversation"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="mb-4 h-10 w-full rounded-control bg-soft px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand"
      />
      {rows.length ? (
        <div className="flex flex-col gap-1">
          {rows.map((chat) => (
            <button
              type="button"
              key={chat.id}
              onClick={() => {
                onOpenChange(false);
                onSelect(chat.id);
              }}
              className="flex items-center gap-3 rounded-lg p-3 text-left outline-none hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-brand"
            >
              {mates[chat.leadId] ? <MateAvatar mate={mates[chat.leadId]!} size={32} /> : <Icon name="message" size={24} />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{chat.title}</span>
                <span className="block truncate text-xs text-ink-soft">
                  {chat.kind === "group" ? "Group" : chat.kind === "thread" ? "Earlier conversation" : mates[chat.leadId]?.role}
                </span>
              </span>
              <Icon name="chevronRight" size={14} className="text-ink-soft" />
            </button>
          ))}
        </div>
      ) : (
        <p className="py-6 text-sm text-ink-soft">
          {search ? "No matches. Try another name." : "Your main mate can help with anything. Add a specialist when you need one."}
        </p>
      )}
      <div className="mt-5 flex gap-2">
        <Button
          variant="outline"
          size="sm"
          icon="plus"
          onClick={() => {
            onOpenChange(false);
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
            onOpenChange(false);
            onCreate("group");
          }}
        >
          Create a group
        </Button>
      </div>
    </Dialog>
  );
}
