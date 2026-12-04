import { MatesWordmark } from "../components/MatesLogo.tsx";
import { Button } from "../components/ui/Button.tsx";
import { cn } from "../lib/utils.ts";
import { platform } from "../platform.ts";

const os = platform.os;

/** Window drag region and sidebar controls, with room for native caption buttons. */
export function TitleBar({ sidebarOpen = true, onToggleSidebar, inert = false }: { sidebarOpen?: boolean; onToggleSidebar?: () => void; inert?: boolean }) {
  if (os === "linux" && !onToggleSidebar) return null;
  return (
    <header inert={inert} aria-hidden={inert || undefined} className={cn("flex h-(--title-bar) shrink-0 items-center gap-2 px-3", onToggleSidebar && "workspace-controls absolute top-0 left-0 z-30", platform.isDesktop && os !== "linux" && "app-drag", os === "darwin" && "traffic-lights-inset", os === "win32" && !onToggleSidebar && "pr-[150px]")}>
      {onToggleSidebar && (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            icon={sidebarOpen ? "sidebarClose" : "sidebar"}
            className="app-no-drag"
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
