import { createContext } from "react";

/** Opens your computer in the panel beside the chat (ComputerPanel.tsx); null where there's no panel (previews). */
export const OpenComputerContext = createContext<(() => void) | null>(null);
