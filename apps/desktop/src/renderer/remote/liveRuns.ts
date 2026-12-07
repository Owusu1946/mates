import { applyRunEvent, applyRunSnapshot, readRunStreamEvents, retryDelay, settledContent, startProgress, type RunProgress } from "@muse-clone/client-core";
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { liveChatOf, type LiveChat } from "../data/liveChat.logic.ts";
import { withReply } from "../data/threadEdit.logic.ts";
import { apiFetch, ensureOk, type GetToken } from "../lib/api.ts";
import { updateThread } from "./thread.ts";


export type RunTarget = {
  runId: string;
  chatKey: readonly unknown[];
  replyId: string;
  parentId: string;
  stream?: ReadableStream<Uint8Array> | null;
};

const following = new Map<string, AbortController>();
export const streamingReplies = new Set<string>();
const STREAM_TRIES = 3;
const GIVE_UP_AFTER = 12;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });

let liveChats: Record<string, LiveChat> = {};
const liveListeners = new Set<() => void>();
function publish(chatId: string, value: LiveChat | null) {
  const { [chatId]: _, ...rest } = liveChats;
  liveChats = value ? { ...rest, [chatId]: value } : rest;
  for (const listener of liveListeners) listener();
}
const subscribeLive = (listener: () => void) => {
  liveListeners.add(listener);
  return () => liveListeners.delete(listener);
};
export const useLiveChats = () => useSyncExternalStore(subscribeLive, () => liveChats);

export const isFollowing = (runId: string) => following.has(runId);

export function stopFollowing(runId: string) {
  following.get(runId)?.abort();
  following.delete(runId);
}

export function followRun(client: QueryClient, getToken: GetToken, target: RunTarget) {
  if (following.has(target.runId)) return;
  const controller = new AbortController();
  following.set(target.runId, controller);
  streamingReplies.add(target.replyId);
  void run(client, getToken, target, controller.signal).finally(() => {
    streamingReplies.delete(target.replyId);
    if (following.get(target.runId) === controller) following.delete(target.runId);
  });
}

async function run(client: QueryClient, getToken: GetToken, target: RunTarget, signal: AbortSignal) {
  let progress: RunProgress = startProgress();
  const chatId = String(target.chatKey[2]);
  publish(chatId, { phase: "thinking" });
  let stream = target.stream ?? null;
  let failures = 0;
  const write = (live: boolean) => {
    publish(chatId, liveChatOf(progress.content, progress.status, progress.settled));
    updateThread(client, target.chatKey, (thread) =>
      withReply(thread, {
        id: target.replyId,
        parentId: target.parentId,
        content: live ? progress.content : settledContent(progress),
        live,
        ...(live ? {} : { status: progress.status === "cancelled" ? { type: "incomplete", reason: "cancelled" } : progress.status === "failed" ? { type: "incomplete", reason: "error" } : { type: "complete", reason: "stop" } }),
      }),
    );
  };
  const apply = (next: RunProgress) => {
    if (next === progress) return;
    progress = next;
    failures = 0;
    write(!progress.settled);
  };

  while (!progress.settled && !signal.aborted && failures < GIVE_UP_AFTER) {
    try {
      const body = stream ?? (await openEvents(getToken, target.runId, progress.cursor, signal));
      stream = null;
      for await (const event of readRunStreamEvents(body, signal)) {
        apply(applyRunEvent(progress, event));
        if (progress.settled) break;
      }
      if (!progress.settled && !signal.aborted) failures++;
    } catch {
      if (signal.aborted) break;
      failures++;
    }
    if (progress.settled || signal.aborted) break;
    if (failures >= STREAM_TRIES) await readSaved(getToken, target.runId, progress, signal).then((snapshot) => snapshot && apply(snapshot), () => undefined);
    if (!progress.settled) await sleep(retryDelay(failures), signal);
  }

  if (signal.aborted || !progress.settled) publish(chatId, null);
  if (signal.aborted) return;
  if (!progress.settled) {
    updateThread(client, target.chatKey, (thread) => ({ ...thread, live: thread.live.filter((id) => id !== target.replyId) }));
  }
  void client.invalidateQueries({ queryKey: ["chats"] });
  void client.invalidateQueries({ queryKey: target.chatKey });
}

async function openEvents(getToken: GetToken, runId: string, after: number, signal: AbortSignal) {
  const response = await ensureOk(
    await apiFetch(getToken, `/v1/runs/${encodeURIComponent(runId)}/events?after=${after}`, { headers: { accept: "text/event-stream", "last-event-id": String(after) }, signal }),
    "The live reply couldn’t be reached.",
  );
  if (!response.body) throw new Error("The live reply came back empty.");
  return response.body;
}

async function readSaved(getToken: GetToken, runId: string, progress: RunProgress, signal: AbortSignal) {
  const response = await ensureOk(await apiFetch(getToken, `/v1/runs/${encodeURIComponent(runId)}?after=${progress.cursor}`, { signal }), "The reply couldn’t be read.");
  const body = (await response.json()) as { run?: { sequence: number; content: unknown[]; status: string; error: string | null } };
  return body.run ? applyRunSnapshot(progress, body.run) : null;
}
