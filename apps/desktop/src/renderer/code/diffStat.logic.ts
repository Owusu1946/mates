export type FileStat = { path: string; additions: number; deletions: number };

export type TreeNode =
  | { kind: "dir"; name: string; path: string; additions: number; deletions: number; children: TreeNode[] }
  | { kind: "file"; name: string; path: string; additions: number; deletions: number };

export function patchStat(path: string, patch: string): FileStat {
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) additions++;
    else if (line.startsWith("-")) deletions++;
  }
  return { path, additions, deletions };
}

/** Long output is kept as its tail, marked with this (code-core's `outputTail`): such a diff is cut. */
const CUT = "…";

/** A change's counts: from its diff, or the coder's own counts when it gave none or it was cut. */
export function patchFileStat(change: { path: string; patch: string; additions?: number; deletions?: number }): FileStat {
  return change.patch && !change.patch.startsWith(CUT) ? patchStat(change.path, change.patch) : { path: change.path, additions: change.additions ?? 0, deletions: change.deletions ?? 0 };
}

export function totalStat(files: FileStat[]): { additions: number; deletions: number } {
  return files.reduce((sum, file) => ({ additions: sum.additions + file.additions, deletions: sum.deletions + file.deletions }), { additions: 0, deletions: 0 });
}

export function compactCount(value: number): string {
  if (value < 1000) return String(value);
  const short = (n: number, unit: string) => `${n < 10 ? n.toFixed(1).replace(/\.0$/, "") : Math.round(n)}${unit}`;
  if (value < 999_500) return short(value / 1000, "k");
  return short(value / 1_000_000, "m");
}

type Dir = { dirs: Map<string, Dir>; files: FileStat[] };

export function fileTree(files: FileStat[]): TreeNode[] {
  const root: Dir = { dirs: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split("/");
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      if (!dir.dirs.has(part)) dir.dirs.set(part, { dirs: new Map(), files: [] });
      dir = dir.dirs.get(part)!;
    }
    dir.files.push(file);
  }

  const build = (dir: Dir, prefix: string): TreeNode[] => {
    const dirs = [...dir.dirs.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, child]): TreeNode => {
        let label = name;
        let current = child;
        while (current.files.length === 0 && current.dirs.size === 1) {
          const [nextName, next] = [...current.dirs.entries()][0]!;
          label = `${label}/${nextName}`;
          current = next;
        }
        const path = prefix ? `${prefix}/${label}` : label;
        const children = build(current, path);
        return { kind: "dir", name: label, path, children, ...totalStat(children) };
      });
    const leaves = [...dir.files]
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((file): TreeNode => ({ kind: "file", name: file.path.split("/").at(-1)!, path: file.path, additions: file.additions, deletions: file.deletions }));
    return [...dirs, ...leaves];
  };

  return build(root, "");
}

/**
 * A diff the diff view can draw, or null: none when it's empty, cut short, or has no hunk. A diff
 * of hunks alone gets its file's headers, which the view needs.
 */
export function displayPatch(path: string, patch: string): string | null {
  if (!patch.trim() || patch.startsWith(CUT) || !/^@@ /m.test(patch)) return null;
  return /^\+\+\+ /m.test(patch) ? patch : `--- a/${path}\n+++ b/${path}\n${patch}`;
}

