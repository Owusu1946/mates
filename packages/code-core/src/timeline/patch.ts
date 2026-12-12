/** A changed file's counts. */
export type FileStat = { path: string; additions: number; deletions: number };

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
