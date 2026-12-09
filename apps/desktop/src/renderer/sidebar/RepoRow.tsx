import { RunStatusDot } from "../code/RunStatusDot.tsx";
import type { CodePlace, RunRow } from "../code/runItems.ts";
import { Icon } from "../components/ui/Icon.tsx";
import { SidebarRow } from "./SidebarRow.tsx";

type RepoRowProps = {
  repo: CodePlace;
  runs: RunRow[];
  isSelected: (kind: "repo" | "run", id: string) => boolean;
  onSelectRepo: () => void;
  onSelectRun: (runId: string) => void;
};

export function RepoRow({ repo, runs, isSelected, onSelectRepo, onSelectRun }: RepoRowProps) {
  return (
    <div className="flex flex-col gap-px">
      <SidebarRow leading={<Icon name={repo.kind === "repo" ? "branch" : "folder"} />} label={repo.name} meta={repo.where} selected={isSelected("repo", repo.id)} onClick={onSelectRepo} />
      {runs.map((run) => (
        <SidebarRow
          key={run.id}
          nested
          leading={<RunStatusDot status={run.status} />}
          label={run.title}
          meta={run.pr ? `#${run.pr}` : run.status === "waiting" ? "needs you" : undefined}
          selected={isSelected("run", run.id)}
          onClick={() => onSelectRun(run.id)}
        />
      ))}
    </div>
  );
}
