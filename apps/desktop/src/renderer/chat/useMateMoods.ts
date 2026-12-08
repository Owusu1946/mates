import { useEffect, useRef, useState } from "react";
import { BEAT_MS } from "../theme/mascotMotion.logic.ts";
import type { Reply } from "./chatFlow.logic.ts";
import { finishedReplying, moodOf, TYPING_SETTLE_MS } from "./mateMood.logic.ts";

export function useMateMoods(replies: Record<string, Reply>) {
  const [typingTo, setTypingTo] = useState<string | null>(null);
  const [happy, setHappy] = useState<ReadonlySet<string>>(new Set());
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const happyTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const previous = useRef(replies);

  useEffect(() => {
    const done = finishedReplying(previous.current, replies);
    previous.current = replies;
    if (!done.length) return;
    setHappy((current) => new Set([...current, ...done]));
    const timer = setTimeout(() => {
      happyTimers.current.delete(timer);
      setHappy((current) => new Set([...current].filter((id) => !done.includes(id))));
    }, BEAT_MS);
    happyTimers.current.add(timer);
  }, [replies]);

  useEffect(() => {
    const timers = happyTimers.current;
    return () => {
      clearTimeout(typingTimer.current);
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);

  return {
    moodOf: (mateId: string) => moodOf(mateId, { replies, typingTo, happy }),
    noteTyping(mateId: string | null) {
      clearTimeout(typingTimer.current);
      setTypingTo(mateId);
      if (mateId) typingTimer.current = setTimeout(() => setTypingTo(null), TYPING_SETTLE_MS);
    },
  };
}
