import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../components/ui/Icon.tsx";
import { Menu, MenuItem, MenuRadioGroup, MenuRadioItem } from "../components/ui/Menu.tsx";
import { Tooltip } from "../components/ui/Tooltip.tsx";
import { cn } from "../lib/utils.ts";
import { folderLabel, PERMISSION_MODES, stripLabelsCompact, type PermissionMode } from "./contextStrip.logic.ts";

/**
 * Coding context around the composer, laid out as T3 Code's is: the permission mode sits in the
 * box's own row beside send (ComposerContextPermissions), and the checkout and branch in a tray
 * tucked under the box (BranchToolbar). What can't change for this work shows as a plain label, the
 * way T3 Code locks them once a thread runs.
 */

const chip = "flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-soft [&_svg]:size-3.5 [&_svg]:shrink-0";
const control = `${chip} outline-none hover:bg-hover-fill hover:text-ink focus-visible:ring-2 focus-visible:ring-brand data-popup-open:bg-hover-fill`;

/** The permission mode, in the composer's row: a menu for new work, a label on a run. */
export function PermissionControl({ mode, onChange }: { mode: PermissionMode; onChange?: (mode: PermissionMode) => void }) {
  const current = PERMISSION_MODES.find((option) => option.mode === mode)!;
  if (!onChange)
    return (
      <Tooltip side="top" content={current.description}>
        <span className={chip} aria-label={`Permissions: ${current.label}`}>
          <Icon name={current.icon} />
          {current.label}
        </span>
      </Tooltip>
    );
  return (
    <Menu
      side="top"
      align="start"
      trigger={
        <button type="button" className={control} aria-label={`Permissions: ${current.label}`}>
          <Icon name={current.icon} />
          {current.label}
          <Icon name="chevronDown" />
        </button>
      }
    >
      <MenuRadioGroup<PermissionMode> value={mode} onChange={onChange}>
        {PERMISSION_MODES.map((option) => (
          <MenuRadioItem key={option.mode} value={option.mode} icon={option.icon}>
            <span className="flex flex-col">
              <span>{option.label}</span>
              <span className="text-2xs text-ink-soft">{option.description}</span>
            </span>
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </Menu>
  );
}

type ContextTrayProps = {
  place: "this PC" | "cloud";
  /** The checkout, when the project offers one (a Git folder): T3 Code's "Current checkout". */
  workspace: string | null;
  /** The Git branch, when there is one: at the tray's end, as T3 Code has it. */
  branch: string | null;
  /** A folder on this computer: its name shows, and its full path is a hover or a copy away. */
  folder: string | null;
};

/** The tray under the composer: where the work runs and in which checkout, then its branch. */
export function ContextTray({ place, workspace, branch, folder }: ContextTrayProps) {
  const tray = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const compactRef = useRef(compact);
  compactRef.current = compact;

  // Labels give way to icons when the tray runs out of room, without flapping at the edge.
  useLayoutEffect(() => {
    const element = tray.current;
    if (!element) return;
    const measure = () => {
      const next = stripLabelsCompact({ compact: compactRef.current, neededWidth: element.scrollWidth, availableWidth: element.clientWidth });
      if (next !== compactRef.current) setCompact(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const label = (text: string) => <span className={cn("truncate", compact && "sr-only")}>{text}</span>;
  const tight = chip.replace("h-7", "h-6").replace("rounded-lg", "rounded-md");
  return (
    <div ref={tray} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
      <Tooltip side="top" content={`Runs on ${place === "cloud" ? "the mates’ cloud" : "this computer"}`}>
        <span className={tight}>
          <Icon name={place === "cloud" ? "cloud" : "monitor"} />
          {label(place === "cloud" ? "Cloud" : "This PC")}
        </span>
      </Tooltip>
      {workspace ? (
        <Tooltip side="top" content="Works in the folder as it is: changes show up there, nothing is committed">
          <span className={tight}>
            <Icon name="folder" />
            {label(workspace)}
          </span>
        </Tooltip>
      ) : (
        folder && (
          <Menu
            side="top"
            trigger={
              <button type="button" className={`${tight} outline-none hover:bg-hover-fill hover:text-ink focus-visible:ring-2 focus-visible:ring-brand data-popup-open:bg-hover-fill`} title={folder}>
                <Icon name="folder" />
                <span className="truncate">{folderLabel(folder)}</span>
              </button>
            }
          >
            <MenuItem icon="copy" onClick={() => void navigator.clipboard.writeText(folder)}>
              Copy full path
            </MenuItem>
          </Menu>
        )
      )}
      <div className="flex-1" />
      {branch && (
        <span className={tight} title={workspace && folder ? folder : undefined}>
          <Icon name="branch" />
          <span className="truncate font-mono">{branch}</span>
        </span>
      )}
    </div>
  );
}
