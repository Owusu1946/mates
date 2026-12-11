import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MessageReaction, SavedReaction } from "@expojet/api-contract/message-reactions";
import { useAuth } from "../auth/account.ts";
import { apiFetch, read } from "../lib/api.ts";

type ReactionData = { reactions: SavedReaction[] };

export function useMessageReactions(chatId: string) {
  const { userId, getToken } = useAuth();
  const client = useQueryClient();
  const queryKey = ["message-reactions", userId, chatId] as const;
  const path = `/v1/chats/${encodeURIComponent(chatId)}`;
  const query = useQuery({
    queryKey,
    enabled: Boolean(userId),
    queryFn: async ({ signal }) =>
      read<ReactionData>(await apiFetch(() => getToken(), `${path}/reactions`, { signal }), "Couldn’t load reactions."),
  });
  const mutation = useMutation({
    mutationFn: async (input: { messageId: string; rowId: string; emoji: MessageReaction; active: boolean }) => {
      await read(
        await apiFetch(() => getToken(), `${path}/messages/${encodeURIComponent(input.messageId)}/reaction`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rowId: input.rowId, emoji: input.emoji, active: input.active }),
        }),
        "Couldn’t save your reaction. Try again.",
      );
    },
    onMutate: async (input) => {
      if (!userId) throw new Error("Sign in to react.");
      await client.cancelQueries({ queryKey });
      const before = client.getQueryData<ReactionData>(queryKey);
      const remaining = (before?.reactions ?? []).filter((reaction) => reaction.rowId !== input.rowId || !reaction.mine);
      client.setQueryData<ReactionData>(queryKey, {
        reactions: input.active
          ? [...remaining, { messageId: input.messageId, rowId: input.rowId, emoji: input.emoji, participantId: userId, mine: true }]
          : remaining,
      });
      return { before };
    },
    onError: (_error, _input, context) => client.setQueryData(queryKey, context?.before),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  return {
    reactions: query.data?.reactions ?? [],
    pending: mutation.isPending || query.isPending || query.isError,
    error: mutation.error?.message ?? query.error?.message,
    toggle: (messageId: string, rowId: string, emoji: MessageReaction) => {
      if (!userId || mutation.isPending || !query.data) return;
      const active = !query.data.reactions.some((reaction) => reaction.rowId === rowId && reaction.mine && reaction.emoji === emoji);
      mutation.mutate({ messageId, rowId, emoji, active });
    },
  };
}
