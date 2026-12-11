import { platform } from "../platform.ts";
import { Collapsible } from "@base-ui/react/collapsible";
import { useEffect, useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../components/ui/Menu.tsx";
import { useResizable } from "../hooks/useResizable.ts";
import { DRAWER, drawerMaxHeight } from "./panelSize.logic.ts";
import { addTerminal, closeTerminal, useProjectTerminals } from "./projectTerminals.ts";
import { ShellView } from "./ShellView.tsx";
import type { FeedEntry } from "./terminalFeed.logic.ts";
import { TerminalView } from "./TerminalView.tsx";

type TerminalDrawerProps = {
  open: boolean;
  /** The mate's commands this run, as they happen; empty when it ran none yet. */
  commands: FeedEntry[];
  /** A folder on this computer: your own terminals open there. Null for a run in the cloud. */
  projectId: string | null;
  onClose: () => void;
};

const COMMANDS_TAB = "commands";
const tabClass =
  "group/tab flex h-6 shrink-0 items-center gap-1 rounded-md ps-1.5 pe-2 text-xs text-ink-soft outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand aria-selected:bg-hover-fill aria-selected:text-ink";

/**
 * The terminal drawer (T3 Code's thread terminal drawer): the mate's commands as it runs them, and,
 * in a folder on this computer, your own terminals beside them, which keep running when you switch
 * runs or close the drawer. The + opens another, or one of the project's scripts.
 */
export function TerminalDrawer({ open, commands, projectId: folderProjectId, onClose }: TerminalDrawerProps) {
  const projectId = platform.terminal ? folderProjectId : null;
  const shells = useProjectTerminals(projectId);
  const [active, setActive] = useState<string>(commands.length || !shells.length ? COMMANDS_TAB : shells[0]!.id);
  const [scripts, setScripts] = useState<{ name: string; command: string }[] | null>(null);
  const { hostStyle, handleProps, dragging } = useResizable({
    storageKey: "mates.drawer-height",
    property: "--drawer-height",
    axis: "y",
    edge: "start",
    defaultSize: DRAWER.defaultHeight,
    min: DRAWER.minHeight,
    max: () => drawerMaxHeight(document.querySelector("[data-run-column]")?.clientHeight ?? window.innerHeight),
  });
  const drawerStyle = { ...hostStyle, "--drawer-thread-min-height": `${DRAWER.threadMinHeight}px` };

  // A tab that closed hands focus to the one before it; with nothing left, the mate's commands.
  const showsCommands = commands.length > 0 || !projectId;
  useEffect(() => {
    if (active === COMMANDS_TAB ? showsCommands : shells.some((shell) => shell.id === active)) return;
    setActive(shells.at(-1)?.id ?? COMMANDS_TAB);
  }, [active, shells, showsCommands]);

  const start = (label: string, command?: string) => {
    if (!projectId) return;
    setActive(addTerminal(projectId, label, command).id);
  };
  // In a folder with nothing open yet, opening the drawer opens a terminal: there's nothing else to show.
  useEffect(() => {
    if (open && projectId && !commands.length && !shells.length) start("Terminal");
    // Only when it opens empty.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId]);

  return (
    <Collapsible.Root open={open} className="contents">
      <Collapsible.Panel render={<section />} data-focus-area={open ? "terminal" : undefined} data-dragging={dragging || undefined} inert={!open} tabIndex={-1} style={drawerStyle} aria-label="Terminal" className="motion-drawer relative flex shrink-0 flex-col border-t border-line bg-canvas outline-none">
        <div {...handleProps} aria-label="Resize the terminal" className="absolute inset-x-0 top-0 z-10 h-2 cursor-row-resize" />
        <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto px-2" role="tablist">
          {showsCommands && (
            <button type="button" role="tab" aria-selected={active === COMMANDS_TAB} onClick={() => setActive(COMMANDS_TAB)} className={tabClass}>
              <Icon name="sparkles" size={14} />
              Mate
            </button>
          )}
          {shells.map((shell) => (
            <div key={shell.id} role="tab" aria-selected={active === shell.id} className={tabClass}>
              <button type="button" className="flex items-center gap-1 outline-none" onClick={() => setActive(shell.id)}>
                <Icon name="terminal" size={14} />
                {shell.label}
              </button>
              <button type="button" aria-label={`Close ${shell.label}`} onClick={() => projectId && closeTerminal(projectId, shell.id)} className="-me-1 ms-0.5 flex size-4 items-center justify-center rounded opacity-0 outline-none group-hover/tab:opacity-70 group-aria-selected/tab:opacity-70 hover:opacity-100! focus-visible:opacity-100">
                <Icon name="x" size={11} />
              </button>
            </div>
          ))}
          {projectId && platform.terminal && (
            <Menu
              onOpenChange={(next) => next && void platform.terminal?.scripts(projectId).then(setScripts, () => setScripts([]))}
              trigger={<Button variant="ghost-muted" size="icon-xs" icon="plus" aria-label="Open a terminal" />}
            >
              <MenuItem icon="terminal" onClick={() => start("Terminal")}>
                New terminal
              </MenuItem>
              {scripts && scripts.length > 0 && (
                <>
                  <MenuSeparator />
                  <MenuLabel>Run a script</MenuLabel>
                  {scripts.map((script) => (
                    <MenuItem key={script.name} icon="play" title={script.command} onClick={() => start(script.name, script.command)}>
                      {script.name}
                    </MenuItem>
                  ))}
                </>
              )}
            </Menu>
          )}
          <div className="flex-1" />
          <Button variant="ghost-muted" size="icon-xs" icon="x" aria-label="Close the terminal" onClick={onClose} />
        </div>
        <div className="relative min-h-0 flex-1">
          {showsCommands && (
            <div className="absolute inset-0" hidden={active !== COMMANDS_TAB}>
              {commands.length ? <TerminalView entries={commands} visible={open && active === COMMANDS_TAB} /> : <p className="px-4 py-3 text-xs text-ink-soft">The commands your mate runs show here as it runs them.</p>}
            </div>
          )}
          {projectId &&
            shells.map((shell) => (
              <div key={shell.id} className="absolute inset-0" hidden={active !== shell.id}>
                <ShellView projectId={projectId} tab={shell} visible={open && active === shell.id} />
              </div>
            ))}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
