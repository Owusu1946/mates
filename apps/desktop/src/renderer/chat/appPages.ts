import { createContext } from "react";

export const AppSendContext = createContext<((text: string) => void) | null>(null);

export const AppQuoteContext = createContext<((quote: { page: string; text: string }) => void) | null>(null);

export const OpenAppContext = createContext<((page: { pageId: string; title: string }) => void) | null>(null);
