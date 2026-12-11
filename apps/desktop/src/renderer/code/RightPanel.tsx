import { Collapsible } from "@base-ui/react/collapsible";
import type { ReactNode } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon, type IconName } from "../components/ui/Icon.tsx";
import { useResizable } from "../hooks/useResizable.ts";
import { PANEL, panelMaxWidth } from "./panelSize.logic.ts";

type RightPanelProps = {
  open: boolean;
  tabs: { id: string; label: string; icon: IconName }[];
  active: string;
  /** With more than one tab: switch to another. */
  onTab?: (id: string) => void;
  onClose: () => void;
  /** T3 Code's maximize: the panel covers the chat until you restore it. */
  maximized?: boolean;
  onMaximize?: () => void;
  children: ReactNode;
};

export function RightPanel({ open, tabs, active, onTab, onClose, maximized = false, onMaximize, children }: RightPanelProps) {
  const { hostStyle, handleProps, dragging } = useResizable({
    storageKey: "mates.panel-width",
    property: "--panel-width",
    axis: "x",
    edge: "start",
    defaultSize: PANEL.defaultWidth,
    min: PANEL.minWidth,
    max: () => panelMaxWidth(window.innerWidth, document.querySelector("[data-run-row]")?.clientWidth),
  });
  return (
    <Collapsible.Root open={open} className="contents">
      <Collapsible.Panel render={<aside />} data-focus-area={open ? "panel" : undefined} data-dragging={dragging || undefined} data-maximized={maximized || undefined} inert={!open} tabIndex={-1} style={maximized ? undefined : hostStyle} className="motion-side-panel relative flex shrink-0 flex-col border-l border-line bg-canvas outline-none data-[maximized]:flex-1 data-[maximized]:border-l-0">
        {!maximized && <div {...handleProps} aria-label="Resize the panel" className="absolute inset-y-0 left-0 z-10 w-2 cursor-col-resize max-[700px]:hidden" />}
        <div className="workspace-panel-header flex h-10 shrink-0 items-center gap-1 border-b border-line px-2" role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === active}
              disabled={!onTab || tabs.length < 2}
              onClick={() => onTab?.(tab.id)}
              className="flex h-6 items-center gap-1 rounded-md ps-1.5 pe-2 text-xs text-ink-soft outline-none transition-colors enabled:hover:text-ink focus-visible:ring-2 focus-visible:ring-brand aria-selected:bg-hover-fill aria-selected:text-ink"
            >
              <Icon name={tab.icon} size={14} />
              {tab.label}
            </button>
          ))}
          <div className="flex-1" />
          {onMaximize && <Button variant="ghost-muted" size="icon-xs" icon={maximized ? "shrink" : "expand"} aria-label={maximized ? "Restore panel size" : "Maximize panel"} onClick={onMaximize} />}
          <Button variant="ghost-muted" size="icon-xs" icon="x" aria-label="Close the panel" onClick={onClose} />
        </div>
        {children}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
