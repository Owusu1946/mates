import { useAuth } from "../auth/account.ts";
import { branchTo, runRequest, type StoredItem } from "@muse-clone/client-core";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { withReply, withSent, type Thread } from "../data/threadEdit.logic.ts";
import { ApiError, apiFetch, ensureOk, type GetToken } from "../lib/api.ts";
import { followRun, stopFollowing } from "./liveRuns.ts";
import { threadKey, updateThread } from "./thread.ts";


type Ask = {
  chatId: string;
  user: { id: string; text: string; parentId: string | null; attachments?: { id: string }[] } | null;
  parentId: string;
  replyId: string;
  resumeRunId?: string;
  choice?: string;
};

type Failure = { reason: string; ask: Ask };
const failures = new Map<string, Failure>();
let failuresVersion = 0;
const listeners = new Set<() => void>();
const changed = () => {
  failuresVersion++;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const failedByChat = new Map<string, { version: number; failed: Map<string, string> }>();
function failedIn(chatId: string): Map<string, string> {
  const held = failedByChat.get(chatId);
  if (held?.version === failuresVersion) return held.failed;
  const failed = new Map([...failures].filter(([, failure]) => failure.ask.chatId === chatId).map(([messageId, failure]) => [messageId, failure.reason]));
  const same = held && held.failed.size === failed.size && [...failed].every(([id, reason]) => held.failed.get(id) === reason);
  failedByChat.set(chatId, { version: failuresVersion, failed: same ? held.failed : failed });
  return same ? held.failed : failed;
}

const runsByReply = new Map<string, string>();

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function reasonOf(error: unknown): string {
  if (error instanceof ApiError && (error.code === "usage_limit" || error.code === "plan_required")) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Couldn’t reach your mate.";
}

async function ask(client: QueryClient, getToken: GetToken, userId: string, request: Ask) {
  const key = threadKey(userId, request.chatId);
  const chatPath = `/v1/chats/${encodeURIComponent(request.chatId)}`;
  if (request.user) {
    const sent = request.user;
    updateThread(client, key, (thread) => withSent(thread, { id: sent.id, text: sent.text, createdAt: new Date().toISOString(), ...(sent.attachments?.length ? { attachments: sent.attachments } : {}) }, sent.parentId));
  }
  const before = client.getQueryData<Thread>(key)?.items.find((item) => item.message.id === request.replyId)?.message;
  updateThread(client, key, (thread) => withReply(thread, { id: request.replyId, parentId: request.parentId, content: [], live: true }));
  try {
    await ensureOk(await apiFetch(getToken, chatPath, { method: "PUT" }), "Couldn’t start this chat.");
    if (request.user) {
      const attachments = request.user.attachments?.length ? { attachments: request.user.attachments } : {};
      const message = { id: request.user.id, role: "user", createdAt: new Date().toISOString(), content: [{ type: "text", text: request.user.text }], ...attachments };
      await ensureOk(await apiFetch(getToken, `${chatPath}/messages`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ parentId: request.user.parentId, message }) }), "Couldn’t send your message.");
    }
    const thread = client.getQueryData<Thread>(key);
    const history = branchTo(thread?.items ?? [], request.parentId).map((item: StoredItem) => item.message);
    const body = runRequest({ chatId: request.chatId, assistantMessageId: request.replyId, parentId: request.parentId, timezone: timezone(), history, ...(request.resumeRunId ? { resumeRunId: request.resumeRunId } : {}), ...(request.choice ? { choice: request.choice } : {}) });
    const response = await ensureOk(
      await apiFetch(getToken, "/v1/runs", { method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream, application/json" }, body: JSON.stringify(body) }),
      "Couldn’t reach your mate.",
    );
    const streamed = response.headers.get("content-type")?.includes("text/event-stream");
    const runId = streamed ? response.headers.get("x-run-id") : ((await response.json()) as { runId?: string; id?: string }).runId;
    if (!runId) throw new Error("Your mate didn’t pick this up. Try again.");
    runsByReply.set(request.replyId, runId);
    if (request.user && failures.delete(request.user.id)) changed();
    followRun(client, getToken, { runId, chatKey: key, replyId: request.replyId, parentId: request.parentId, stream: streamed ? response.body : null });
  } catch (error) {
    updateThread(client, key, (thread) => {
      const live = thread.live.filter((id) => id !== request.replyId);
      if (before) return { ...thread, live, items: thread.items.map((item) => (item.message.id === request.replyId ? { ...item, message: before } : item)) };
      return { ...thread, live, items: thread.items.filter((item) => item.message.id !== request.replyId), headId: thread.headId === request.replyId ? request.parentId : thread.headId };
    });
    if (request.user) {
      failures.set(request.user.id, { reason: reasonOf(error), ask: request });
      changed();
    }
    throw error;
  }
}

export type ChatActions = {
  send: (text: string, options?: { attachments?: { id: string }[] }) => Promise<void>;
  regenerate: (userMessageId: string) => Promise<void>;
  edit: (messageId: string, text: string) => Promise<void>;
  retry: (messageId: string) => Promise<void>;
  stop: () => Promise<void>;
  resume: (replyId: string, resumeRunId: string, choice?: string) => Promise<string | null>;
  failed: Map<string, string>;
};

export function useChatActions(chatId: string): ChatActions {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  useSyncExternalStore(subscribe, () => failuresVersion);
  const token: GetToken = () => getToken();
  const key = threadKey(userId, chatId);
  const thread = () => client.getQueryData<Thread>(key);
  const run = (request: Ask) => (userId ? ask(client, token, userId, request).catch(() => undefined) : Promise.resolve());
  const id = () => crypto.randomUUID();

  return {
    send: (text, options) => {
      const userMessage = id();
      const attachments = options?.attachments?.length ? { attachments: options.attachments } : {};
      return run({ chatId, user: { id: userMessage, text, parentId: thread()?.headId ?? null, ...attachments }, parentId: userMessage, replyId: id() });
    },
    regenerate: (userMessageId) => run({ chatId, user: null, parentId: userMessageId, replyId: id() }),
    edit: (messageId, text) => {
      const original = thread()?.items.find((item) => item.message.id === messageId);
      const userMessage = id();
      return run({ chatId, user: { id: userMessage, text, parentId: original?.parentId ?? null }, parentId: userMessage, replyId: id() });
    },
    retry: (messageId) => {
      const failure = failures.get(messageId);
      return failure ? run(failure.ask) : Promise.resolve();
    },
    stop: async () => {
      const live = thread()?.live ?? [];
      const runIds = live.map((replyId) => runsByReply.get(replyId)).filter((runId): runId is string => Boolean(runId));
      if (!runIds.length) {
        const response = await apiFetch(token, `/v1/runs?chatId=${encodeURIComponent(chatId)}`).catch(() => null);
        const body = response?.ok ? ((await response.json()) as { runs?: { id: string; status: string }[] }) : null;
        runIds.push(...(body?.runs ?? []).filter((candidate) => candidate.status === "queued" || candidate.status === "running").map((candidate) => candidate.id));
      }
      await Promise.all(runIds.map((runId) => apiFetch(token, `/v1/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" }).catch(() => stopFollowing(runId))));
    },
    resume: async (replyId, resumeRunId, choice) => {
      const parentId = thread()?.items.find((item) => item.message.id === replyId)?.parentId;
      if (!userId || !parentId) return "This reply can’t carry on from here.";
      try {
        await ask(client, token, userId, { chatId, user: null, parentId, replyId, resumeRunId, ...(choice ? { choice } : {}) });
        return null;
      } catch (error) {
        return reasonOf(error);
      }
    },
    failed: failedIn(chatId),
  };
}
