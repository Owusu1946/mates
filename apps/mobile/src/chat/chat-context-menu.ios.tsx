import type { ReactNode } from "react";
import { Button, ContextMenu, Host, RNHostView } from "@expo/ui/swift-ui";
import type { ChatContextAction } from "./chat-context-menu";

export function ChatContextMenu({ children, preview, actions, active = true }: { children: ReactNode; preview: ReactNode; actions: ChatContextAction[]; active?: boolean }) {
  if (!active) return <>{children}</>;
  return (
    <Host matchContents>
      <ContextMenu>
        <ContextMenu.Trigger>
          <RNHostView matchContents><>{children}</></RNHostView>
        </ContextMenu.Trigger>
        <ContextMenu.Preview>
          <RNHostView matchContents><>{preview}</></RNHostView>
        </ContextMenu.Preview>
        <ContextMenu.Items>
          {actions.map((action) => (
            <Button key={action.title} label={action.title} systemImage={action.icon} role={action.destructive ? "destructive" : "default"} onPress={action.onPress} />
          ))}
        </ContextMenu.Items>
      </ContextMenu>
    </Host>
  );
}
