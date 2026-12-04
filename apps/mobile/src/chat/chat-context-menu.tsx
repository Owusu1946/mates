import type { ReactNode } from "react";
import { Fragment } from "react";

export type ChatContextAction = {
  title: string;
  icon: "checkmark.circle" | "pin" | "pin.slash" | "pencil" | "info.circle" | "trash";
  onPress: () => void;
  destructive?: boolean;
};

export function ChatContextMenu({ children }: { children: ReactNode; preview: ReactNode; actions: ChatContextAction[]; active?: boolean; size?: { width: number; height: number } }) {
  return <Fragment>{children}</Fragment>;
}
