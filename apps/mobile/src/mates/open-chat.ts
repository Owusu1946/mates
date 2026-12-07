import { useAui } from "@assistant-ui/react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

export function useOpenChat() {
  const aui = useAui();
  const client = useQueryClient();
  return useCallback(
    async (chatId: string) => {
      await Promise.all([client.refetchQueries({ queryKey: ["chats"] }), client.refetchQueries({ queryKey: ["mates"] })]).catch(() => undefined);
      await aui.threads.reload();
      await aui.threads.switchToThread(chatId);
    },
    [aui, client],
  );
}

export function useRefreshCrew() {
  const client = useQueryClient();
  return useCallback(() => {
    void client.invalidateQueries({ queryKey: ["chats"] });
    void client.invalidateQueries({ queryKey: ["mates"] });
  }, [client]);
}
