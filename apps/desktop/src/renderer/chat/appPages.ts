import { createContext } from "react";

/** What a live page in a chat can ask of it: say something as you (window.mates.send). */
export const AppSendContext = createContext<((text: string) => void) | null>(null);

/** Quotes part of a live page into the composer (a pick in Point mode, or a selection). */
export const AppQuoteContext = createContext<((quote: { page: string; text: string }) => void) | null>(null);

/** Opens a live page in the panel beside the chat. */
export const OpenAppContext = createContext<((page: { pageId: string; title: string }) => void) | null>(null);
