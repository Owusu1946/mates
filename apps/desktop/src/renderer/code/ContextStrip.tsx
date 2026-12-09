import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../components/ui/Icon.tsx";
import { Menu, MenuItem, MenuRadioGroup, MenuRadioItem } from "../components/ui/Menu.tsx";
import { Tooltip } from "../components/ui/Tooltip.tsx";
import { cn } from "../lib/utils.ts";
import { folderLabel, PERMISSION_MODES, stripLabelsCompact, type PermissionMode } from "./contextStrip.logic.ts";

/**
 * The strip under the composer (T3 Code's BranchToolbar): where the work runs, in which checkout,
 * on which branch or folder, and, at the end, how much the coder may do without asking. What can't
 * be changed for this work shows as a plain label, the way T3 Code locks the strip once a thread runs.
 */

type ContextStripProps = {
  place: "this PC" | "cloud";
  /** The checkout, when the project offers one (a Git folder): T3 Code's "Current checkout". */
  workspace: string | null;
  /** The Git branch, when there is one. */
  branch: string | null;
  /** A folder on this computer: its name shows, and its full path is a hover or a copy away. */
  folder: string | null;
  mode: PermissionMode;
  /** Only new work picks its mode; a run shows the one it has. */
  onModeChange?: (mode: PermissionMode) => void;
};

const chip = "flex h-6 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-xs text-ink-soft [&_svg]:size-3.5 [&_svg]:shrink-0";
const control = `${chip} outline-none hover:bg-hover-fill hover:text-ink focus-visible:ring-2 focus-visible:ring-brand data-popup-open:bg-hover-fill`;

export function ContextStrip({ place, workspace, branch, folder, mode, onModeChange }: ContextStripProps) {
  const strip = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const compactRef = useRef(compact);
  compactRef.current = compact;

  // Labels give way to icons when the strip runs out of room, without flapping at the edge.
  useLayoutEffect(() => {
    const element = strip.current;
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

  const current = PERMISSION_MODES.find((option) => option.mode === mode)!;
  const label = (text: string) => <span className={cn("truncate", compact && "sr-only")}>{text}</span>;
  const placeLabel = place === "cloud" ? "Cloud" : "This PC";

  return (
    <div ref={strip} className="flex min-w-0 items-center gap-1 overflow-hidden">
      <Tooltip side="top" content={`Runs on ${place === "cloud" ? "the mates’ cloud" : "this computer"}`}>
        <span className={chip}>
          <Icon name={place === "cloud" ? "cloud" : "monitor"} />
          {label(placeLabel)}
        </span>
      </Tooltip>
      {workspace && (
        <Tooltip side="top" content="Works in the folder as it is: changes show up there, nothing is committed">
          <span className={chip}>
            <Icon name="folder" />
            {label(workspace)}
          </span>
        </Tooltip>
      )}
      {branch ? (
        <span className={chip}>
          <Icon name="branch" />
          <span className="truncate font-mono">{branch}</span>
        </span>
      ) : (
        folder && (
          <Menu
            side="top"
            trigger={
              <button type="button" className={control} title={folder}>
                <Icon name="folder" />
                <span className="truncate font-mono">{folderLabel(folder)}</span>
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
      {onModeChange ? (
        <Menu
          side="top"
          align="end"
          trigger={
            <button type="button" className={control} aria-label={`Permissions: ${current.label}`}>
              <Icon name={current.icon} />
              {label(current.label)}
              <Icon name="chevronDown" />
            </button>
          }
        >
          <MenuRadioGroup<PermissionMode> value={mode} onChange={onModeChange}>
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
      ) : (
        <Tooltip side="top" content={current.description}>
          <span className={chip} aria-label={`Permissions: ${current.label}`}>
            <Icon name={current.icon} />
            {label(current.label)}
          </span>
        </Tooltip>
      )}
    </div>
  );
}
