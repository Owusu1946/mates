import { createContext } from "react";

export const OpenChatContext = createContext<((chatId: string) => void) | null>(null);
