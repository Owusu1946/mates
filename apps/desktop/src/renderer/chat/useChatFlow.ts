import { useEffect, useReducer } from "react";
import { chatFlowReducer, type ChatFlow } from "./chatFlow.logic.ts";

const THINKING_MS = 600;
const WORD_MS = 90;

export function useChatFlowFrom(init: () => ChatFlow) {
  const [flow, dispatch] = useReducer(chatFlowReducer, undefined, init);

  useEffect(() => {
    const timers = Object.values(flow.replies).map((reply) =>
      reply.phase === "thinking"
        ? setTimeout(() => dispatch({ type: "stream", chatId: reply.chatId }), THINKING_MS)
        : setTimeout(() => dispatch({ type: "tick", chatId: reply.chatId, words: 1 }), WORD_MS),
    );
    return () => timers.forEach(clearTimeout);
  }, [flow.replies]);

  return [flow, dispatch] as const;
}
