export const MESSAGE_REACTIONS = [
  { emoji: "❤️", label: "Love" },
  { emoji: "😂", label: "Laugh" },
  { emoji: "🎉", label: "Celebrate" },
  { emoji: "💡", label: "Insightful" },
  { emoji: "🤔", label: "Thinking" },
  { emoji: "🙏", label: "Thanks" },
] as const;

export type MessageReaction = (typeof MESSAGE_REACTIONS)[number]["emoji"];
export type SavedReaction = { messageId: string; rowId: string; emoji: MessageReaction; participantId: string; mine: boolean };
