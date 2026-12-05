import { MatesWordmark } from "../components/MatesLogo.tsx";
import { MOD } from "../components/ui/Kbd.tsx";
import { Menu, MenuItem } from "../components/ui/Menu.tsx";
import { Button } from "../components/ui/Button.tsx";
import { cn } from "../lib/utils.ts";

const platform = window.mates.platform;

/** Window drag region and sidebar controls, with room for native caption buttons. */
export function TitleBar({ sidebarOpen = true, onToggleSidebar, newChat }: {
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  newChat?: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onNewMate: () => void;
    onNewGroup: () => void;
  };
}) {
  if (platform === "linux" && !onToggleSidebar) return null;
  return (
    <header className={cn("flex h-(--title-bar) shrink-0 items-center gap-2 px-3", onToggleSidebar && "workspace-controls absolute top-0 left-0 z-30", onToggleSidebar && sidebarOpen && "w-(--sidebar-width)", platform !== "linux" && "app-drag", platform === "darwin" && "traffic-lights-inset", platform === "win32" && !onToggleSidebar && "pr-[150px]")}>
      {onToggleSidebar && (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            icon={sidebarOpen ? "sidebarClose" : "sidebar"}
            className="app-no-drag"
            title={`Toggle sidebar · ${MOD} B`}
            aria-keyshortcuts="Control+B Meta+B"
            aria-label="Toggle main sidebar"
            aria-pressed={sidebarOpen}
            onClick={onToggleSidebar}
          />
          {sidebarOpen && <MatesWordmark compact />}
          {newChat && (
            <div className="app-no-drag ml-auto">
              <Menu
                align="end"
                triggerTooltip={`New chat · ${MOD} N`}
                open={newChat.open}
                onOpenChange={newChat.onOpenChange}
                trigger={<Button variant="ghost" size="icon-sm" icon="compose" aria-label="New chat" />}
              >
                <MenuItem icon="plus" onClick={newChat.onNewMate}>New mate</MenuItem>
                <MenuItem icon="users" onClick={newChat.onNewGroup}>New group</MenuItem>
              </Menu>
            </div>
          )}
        </>
      )}
      {platform === "win32" && !onToggleSidebar && <span className="text-xs text-ink-soft">Mates</span>}
    </header>
  );
}
