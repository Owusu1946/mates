import type { ReactNode } from "react";
import { Fragment } from "react";

export type ChatContextAction = {
  title: string;
  icon: "pin" | "pin.slash" | "pencil" | "info.circle" | "trash";
  onPress: () => void;
  destructive?: boolean;
};

export function ChatContextMenu({ children }: { children: ReactNode; preview: ReactNode; actions: ChatContextAction[]; onLongPress: () => void }) {
  return <Fragment>{children}</Fragment>;
}
