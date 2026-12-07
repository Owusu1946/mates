import { createContext } from "react";

export const OpenRunContext = createContext<(runId: string) => void>(() => {});
