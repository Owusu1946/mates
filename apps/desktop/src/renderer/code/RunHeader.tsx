import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { MOD } from "../components/ui/Kbd.tsx";
import { Tooltip } from "../components/ui/Tooltip.tsx";
import { cn } from "../lib/utils.ts";
import type { RunRow, RunStatus } from "./runItems.ts";
import { RunStatusDot } from "./RunStatusDot.tsx";
import type { SiteButton } from "./site.logic.ts";

type RunHeaderProps = {
  run: Pick<RunRow, "title" | "branch" | "where" | "pr">;
  repoName: string;
  status: RunStatus;
  diffOpen: boolean;
  terminalOpen: boolean;
  hasTerminal: boolean;
  onToggleDiff: () => void;
  /** A cloud project's files (FilesPanel): shown when the run is in one. */
  files?: { open: boolean; onToggle: () => void };
  onToggleTerminal: () => void;
  workbench: boolean;
  /** A finished project run can be undone; once it is, the header says so. */
  undo?: { state: "ready" | "undone"; onUndo: () => void };
  /** A cloud website's published site (SiteDialog): publish it, or see it once it's live. */
  site?: { button: SiteButton; onOpen: () => void };
};

const SITE_TIP: Record<SiteButton["tone"], string> = {
  plain: "Put it live at its own address",
  busy: "Building and putting it live",
  live: "Your published site",
  update: "The project changed since it was published",
  failed: "Couldn’t check the site. Click to try again.",
};

const STATUS_TEXT: Record<RunStatus, string> = { working: "Working", waiting: "Needs you", done: "Done", ready: "Stopped", failed: "Couldn’t finish" };

export function RunHeader({ run, repoName, status, diffOpen, terminalOpen, hasTerminal, onToggleDiff, onToggleTerminal, workbench, undo, files, site }: RunHeaderProps) {
  return (
    <header className="workspace-page-header flex h-13 shrink-0 items-center gap-4 border-b border-line px-6">
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold">{run.title}</h2>
        <p className="flex min-w-0 items-center gap-1.5 text-2xs text-ink-soft">
          <span className="flex shrink-0 items-center gap-0.5">
            <span aria-hidden="true"><RunStatusDot status={status} /></span>
            {STATUS_TEXT[status]}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate font-mono">
            {repoName} · {run.branch}
          </span>
          <span aria-hidden="true">·</span>
          <span className="flex shrink-0 items-center gap-1">
            <Icon name={run.where === "cloud" ? "cloud" : "monitor"} size={12} />
            {run.where === "cloud" ? "Cloud" : "This PC"}
          </span>
        </p>
      </div>
      {run.pr && (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-ink-soft">
          <Icon name="pr" size={14} />
          #{run.pr}
        </span>
      )}
      {undo?.state === "undone" && <span className="shrink-0 text-xs text-ink-soft">Undone</span>}
      {undo?.state === "ready" && (
        <Tooltip side="bottom" content="Put back what this run changed">
          <Button variant="ghost-muted" size="sm" icon="retry" onClick={undo.onUndo}>
            Undo
          </Button>
        </Tooltip>
      )}
      {site && (
        <Tooltip side="bottom" content={SITE_TIP[site.button.tone]}>
          <Button variant={site.button.tone === "plain" || site.button.tone === "update" ? "secondary" : "ghost-muted"} icon={site.button.tone === "failed" ? "alert" : "globe"} size="sm" onClick={site.onOpen} className={cn(site.button.tone === "busy" && "shimmer")}>
            {site.button.tone === "live" && <span className="size-1.5 rounded-full bg-ok-ink" aria-hidden="true" />}
            {site.button.label}
          </Button>
        </Tooltip>
      )}
      {workbench && <div className="flex shrink-0 items-center gap-1">
        {hasTerminal && (
          <Tooltip side="bottom" content={`Terminal  ${MOD} J`}>
            <Button variant={terminalOpen ? "secondary" : "ghost-muted"} size="icon-sm" icon="terminal" aria-label="Terminal" aria-pressed={terminalOpen} onClick={onToggleTerminal} />
          </Tooltip>
        )}
        {files && (
          <Tooltip side="bottom" content="The project’s files">
            <Button variant={files.open ? "secondary" : "ghost-muted"} size="icon-sm" icon="folder" aria-label="Files" aria-pressed={files.open} onClick={files.onToggle} />
          </Tooltip>
        )}
        <Tooltip side="bottom" content={`Diff  ${MOD} D`}>
          <Button variant={diffOpen ? "secondary" : "ghost-muted"} size="icon-sm" icon="columns" aria-label="Diff" aria-pressed={diffOpen} onClick={onToggleDiff} />
        </Tooltip>
      </div>}
    </header>
  );
}
