import { Host } from "@expo/ui";
import { Button, ContextMenu, RNHostView } from "@expo/ui/swift-ui";
import type { ReactElement, ReactNode } from "react";
import { Fragment } from "react";
import { View } from "react-native";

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
  size,
}: {
  children: ReactNode;
  preview: ReactNode;
  actions: ChatContextAction[];
  active?: boolean;
  /**
   * The row's own size. A row sizes itself from its parent (full width, text that flexes), so a
   * host that sizes itself from the row ends up with no size at all and every row collapses onto
   * the first. With a size, a plain view holds that space in the list's layout (the native host
   * doesn't report its height back), and the host and the row fill it.
   */
  size?: { width: number; height: number };
}) {
  if (!active) return <Fragment>{children}</Fragment>;

  const menu = (
    <Host {...(size ? { style: { width: size.width, height: size.height } } : { matchContents: true })}>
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
          <RNHostView matchContents={!size}>{children as ReactElement}</RNHostView>
        </ContextMenu.Trigger>
        <ContextMenu.Preview>
          <RNHostView matchContents>{preview as ReactElement}</RNHostView>
        </ContextMenu.Preview>
      </ContextMenu>
    </Host>
  );
  return size ? <View style={{ width: size.width, height: size.height }}>{menu}</View> : menu;
}
