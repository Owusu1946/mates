import { MatesWordmark } from "../components/MatesLogo.tsx";
import { MOD } from "../components/ui/Kbd.tsx";
import { Button } from "../components/ui/Button.tsx";
import { cn } from "../lib/utils.ts";

import { platform } from "../platform.ts";

const os = platform.os;

export function TitleBar({ sidebarOpen = true, onToggleSidebar, inert = false }: {
  inert?: boolean;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;

}) {
  if (os === "linux" && !onToggleSidebar) return null;
  return (
    <header inert={inert} aria-hidden={inert || undefined} className={cn("flex h-(--title-bar) shrink-0 items-center gap-2 px-3", onToggleSidebar && "workspace-controls absolute top-0 left-0 z-30", onToggleSidebar && sidebarOpen && "w-(--sidebar-width)", platform.isDesktop && os !== "linux" && "app-drag", os === "darwin" && "traffic-lights-inset", os === "win32" && !onToggleSidebar && "pr-[150px]")}>
      {onToggleSidebar && (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            icon={sidebarOpen ? "sidebarClose" : "sidebar"}
            className="app-no-drag"
            title={platform.isDesktop ? `Toggle sidebar · ${MOD} B` : "Toggle sidebar"}
            aria-keyshortcuts={platform.isDesktop ? "Control+B Meta+B" : undefined}
            aria-label="Toggle main sidebar"
            aria-pressed={sidebarOpen}
            onClick={onToggleSidebar}
          />
          {sidebarOpen && <MatesWordmark compact />}

        </>
      )}
      {os === "win32" && !onToggleSidebar && <span className="text-xs text-ink-soft">Mates</span>}
    </header>
  );
}
