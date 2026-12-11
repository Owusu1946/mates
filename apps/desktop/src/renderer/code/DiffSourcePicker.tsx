import { platform } from "../platform.ts";
import { useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Menu, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSubmenu } from "../components/ui/Menu.tsx";
import { commitAge, sourceFromValue, sourceLabel, sourceValue, type BranchCommit, type DiffSource } from "./diffSource.logic.ts";

type DiffSourcePickerProps = {
  projectId: string;
  source: DiffSource;
  /** The branch a branch's changes are against, once read. */
  base: string | null;
  onSource: (source: DiffSource) => void;
};

/**
 * T3 Code's diff scope menu (apps/web DiffPanel.tsx): this run, what isn't committed, the branch,
 * and the branch's commits. The commit list is read when the menu opens and kept while it's open,
 * so rows don't move under the pointer.
 */
export function DiffSourcePicker({ projectId, source, base, onSource }: DiffSourcePickerProps) {
  const [open, setOpen] = useState(false);
  const [commits, setCommits] = useState<{ commits: BranchCommit[]; truncated: boolean } | null>(null);
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    platform.code?.commits(projectId).then(setCommits, () => setCommits({ commits: [], truncated: false }));
  };
  const pick = (value: string) => {
    const next = sourceFromValue(value, commits?.commits ?? []);
    if (next) onSource(next);
    setOpen(false);
  };
  const value = sourceValue(source);

  if (!platform.code) return null;
  return (
    <Menu
      open={open}
      onOpenChange={onOpenChange}
      trigger={
        <Button variant="secondary" size="xs" className="min-w-0 max-w-56" aria-label={`Diff source: ${sourceLabel(source, base)}`}>
          <span className="truncate">{sourceLabel(source, base)}</span>
          <Icon name="chevronDown" className="size-3.5! opacity-70" />
        </Button>
      }
    >
      <MenuRadioGroup value={value} onChange={pick}>
        <MenuRadioItem value="run">This run</MenuRadioItem>
        <MenuRadioItem value="uncommitted">Uncommitted</MenuRadioItem>
        <MenuRadioItem value="branch">{base ? `Changes since ${base}` : "This branch"}</MenuRadioItem>
      </MenuRadioGroup>
      <MenuSeparator />
      <MenuSubmenu label="Commits">
        <div className="max-h-80 w-80 overflow-y-auto">
          {commits === null ? (
            <MenuLabel>Loading commits…</MenuLabel>
          ) : commits.commits.length === 0 ? (
            <MenuLabel>No commits on this branch yet.</MenuLabel>
          ) : (
            <MenuRadioGroup value={value} onChange={pick}>
              {commits.commits.map((commit) => (
                <MenuRadioItem key={commit.sha} value={`commit:${commit.sha}`}>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate" title={commit.subject}>
                      {commit.subject || commit.sha.slice(0, 7)}
                    </span>
                    <span className="shrink-0 text-xs text-ink-soft tabular-nums">{commitAge(commit.committedAt)}</span>
                  </span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          )}
          {commits?.truncated && <MenuLabel>Showing the latest {commits.commits.length}.</MenuLabel>}
        </div>
      </MenuSubmenu>
    </Menu>
  );
}
