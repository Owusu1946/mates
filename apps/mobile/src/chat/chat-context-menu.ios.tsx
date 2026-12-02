import { Host } from "@expo/ui";
import { Button, ContextMenu, RNHostView } from "@expo/ui/swift-ui";
import type { ReactElement, ReactNode } from "react";
import { Fragment } from "react";

export type ChatContextAction = {
  title: string;
  icon: "checkmark.circle" | "pin" | "pin.slash" | "pencil" | "info.circle" | "trash";
  onPress: () => void;
  destructive?: boolean;
};

export function ChatContextMenu({
  children,
  preview,
  actions,
  active = true,
}: {
  children: ReactNode;
  preview: ReactNode;
  actions: ChatContextAction[];
  active?: boolean;
}) {
  if (!active) return <Fragment>{children}</Fragment>;

  return (
    <Host matchContents>
      <ContextMenu>
        <ContextMenu.Items>
          {actions.map((action) => (
            <Button
              key={action.title}
              label={action.title}
              systemImage={action.icon}
              role={action.destructive ? "destructive" : undefined}
              onPress={action.onPress}
            />
          ))}
        </ContextMenu.Items>
        <ContextMenu.Trigger>
          <RNHostView matchContents>{children as ReactElement}</RNHostView>
        </ContextMenu.Trigger>
        <ContextMenu.Preview>
          <RNHostView matchContents>{preview as ReactElement}</RNHostView>
        </ContextMenu.Preview>
      </ContextMenu>
    </Host>
  );
}
