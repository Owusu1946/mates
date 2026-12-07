import { createContext } from "react";

export const OpenComputerContext = createContext<(() => void) | null>(null);
