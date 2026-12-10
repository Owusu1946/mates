import { useAuiState } from "@assistant-ui/react-native";
import { useCurrentChat, useMateName, useMates } from "../mates/data";

// Keep the early thinking line and the activity header on the same mate.
export function useReplyMate() {
  const fallbackName = useMateName();
  const chat = useCurrentChat();
  const mates = useMates();
  const mentionedMateId = useAuiState((state) => {
    const latestUser = [...state.thread.messages].reverse().find((message) => message.role === "user");
    const text = latestUser?.content.filter((part) => part.type === "text").map((part) => part.text).join("\n") ?? "";
    return text.match(/@[^\n{}]{1,80}?\{([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}/i)?.[1] ?? null;
  });
  const mentionedMate = mentionedMateId ? mates.data?.mates.find((mate) => mate.id === mentionedMateId) : undefined;
  const currentMate = chat?.kind === "mate"
    ? chat.mate ?? undefined
    : chat?.kind === "group"
      ? chat.members.find((mate) => mate.id === chat.leaderMateId) ?? mates.data?.mates.find((mate) => mate.isDefault)
      : chat?.mate ?? mates.data?.mates.find((mate) => mate.isDefault);
  const mate = mentionedMate ?? currentMate;
  return { mate, mateName: mate?.name ?? fallbackName };
}
