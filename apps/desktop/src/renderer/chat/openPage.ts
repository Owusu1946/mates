import { createContext } from "react";

export const OpenPageContext = createContext<((url: string) => void) | null>(null);
