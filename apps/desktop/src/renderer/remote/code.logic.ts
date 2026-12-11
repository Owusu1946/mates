import { permissionModeOf } from "../code/contextStrip.logic.ts";
import { runStatusOf } from "@muse-clone/code-core/timeline";
import type { CodePlace, RunRow } from "../code/runItems.ts";

/** What the API lists (GET /v1/code-projects and /v1/code-runs). */
export type ApiProject = { id: string; name: string; place: "computer" | "cloud" };
export type ApiRun = { id: string; title: string; repo: string; projectId: string | null; branch: string; status: string; place: "computer" | "cloud"; permissionMode?: string; pr: number | null; undone?: boolean; createdAt: string };

const where = (place: "computer" | "cloud") => (place === "computer" ? "this PC" : "cloud");
export const codeKey = (userId: string | null | undefined) => ["code", userId] as const;

/** Projects first, then GitHub repos that have runs; each run under where it happened. */
export function codePlaces(projects: ApiProject[], runs: ApiRun[]): { places: CodePlace[]; runs: RunRow[] } {
  const places: CodePlace[] = projects.map((project) => ({ id: project.id, name: project.name, where: where(project.place), kind: "project" }));
  const known = new Set(places.map((place) => place.id));
  const rows: RunRow[] = [];
  for (const run of runs) {
    const placeId = run.projectId ?? `repo:${run.repo}`;
    if (!known.has(placeId)) {
      // A project deleted since keeps its runs out of the list; a repo shows up with its first run.
      if (run.projectId) continue;
      places.push({ id: placeId, name: run.repo, where: where(run.place), kind: "repo" });
      known.add(placeId);
    }
    rows.push({ id: run.id, title: run.title, placeId, branch: run.branch, where: where(run.place), pr: run.pr, status: runStatusOf(run.status), permissionMode: permissionModeOf(run.permissionMode), undone: run.undone === true, createdAt: run.createdAt });
  }
  return { places, runs: rows };
}
