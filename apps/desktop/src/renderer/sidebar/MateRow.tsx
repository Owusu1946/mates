import { MateAvatar } from "../chat/MateAvatar.tsx";
import type { Chat, Mate } from "../data/sampleCrew.ts";
import { ChatRow } from "./ChatRow.tsx";

type MateRowProps = {
  chat: Chat;
  mate: Mate;
  selected: boolean;
  unread: boolean;
  jump: number | null;
  onSelect: () => void;
  pin?: { full: boolean; onToggle: () => void };
};

function subtitleFor(mate: Mate, chat: Chat) {
  switch (mate.status) {
    case "waiting":
      return <span className="text-caution-ink">Needs you</span>;
    case "thinking":
      return <span className="shimmer">Thinking…</span>;
    case "listening":
      return "Listening…";
    case "working":
      return mate.step ?? "Writing…";
    default:
      return chat.preview;
  }
}

export function MateRow({ chat, mate, selected, unread, jump, onSelect, pin }: MateRowProps) {
  return <ChatRow face={<MateAvatar mate={mate} size={34} />} title={chat.title} subtitle={subtitleFor(mate, chat)} time={chat.time} unread={unread} selected={selected} jump={jump} onSelect={onSelect} pin={pin} />;
}
