import assert from "node:assert/strict";
import { test } from "node:test";
import { codePlaces, type ApiRun } from "./code.logic.ts";

const run = (id: string, values: Partial<ApiRun>): ApiRun => ({ id, title: id, repo: "asaselink", projectId: null, branch: "main", status: "done", place: "cloud", pr: null, createdAt: "2026-12-09T10:00:00Z", ...values });

test("projects come first, then each GitHub repo with runs, and every run sits under where it happened", () => {
  const { places, runs } = codePlaces(
    [{ id: "p1", name: "asaselink", place: "computer" }],
    [run("r1", { projectId: "p1", status: "coding", place: "computer", permissionMode: "supervised" }), run("r2", { repo: "Owusu1946/mates", pr: 12, undone: true }), run("r3", { projectId: "gone" })],
  );
  assert.deepEqual(places, [
    { id: "p1", name: "asaselink", where: "this PC", kind: "project" },
    { id: "repo:Owusu1946/mates", name: "Owusu1946/mates", where: "cloud", kind: "repo" },
  ]);
  assert.deepEqual(runs.map((row) => [row.id, row.placeId, row.status, row.pr, row.permissionMode, row.undone]), [
    ["r1", "p1", "working", null, "supervised", false],
    // An API from before modes says nothing: full access.
    ["r2", "repo:Owusu1946/mates", "done", 12, "full-access", true],
  ]);
});
