import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { undoInCloud, undoRefusal } from "./code-undo.js";
import type { CodeRun } from "./code-runs.js";
import type { Computer } from "./computer.js";

const done = { projectId: "p1", status: "done", undoneAt: null, deviceId: null, startCommit: "a", endCommit: "b", repo: "bakery" } as Pick<CodeRun, "projectId" | "status" | "undoneAt" | "deviceId" | "startCommit" | "endCommit" | "repo">;

describe("when a run can be undone", () => {
  it("only a finished project run, once, while nothing else works in the project", () => {
    expect(undoRefusal(done, false)).toBeNull();
    expect(undoRefusal({ ...done, projectId: null }, false)).toMatch(/closing its pull request/);
    expect(undoRefusal({ ...done, status: "coding" }, false)).toMatch(/finished run/);
    expect(undoRefusal({ ...done, undoneAt: new Date() }, false)).toMatch(/already undone/);
    expect(undoRefusal(done, true)).toMatch(/Wait for the work in bakery/);
  });

  it("a cloud run needs its commits; a run on your computer uses the computer's checkpoints", () => {
    expect(undoRefusal({ ...done, startCommit: null }, false)).toMatch(/before Mates could undo/);
    expect(undoRefusal({ ...done, deviceId: "d1", startCommit: null, endCommit: null }, false)).toBeNull();
  });
});

/** A sandbox that really runs: the project is a Git repo in a temp folder, /work/ is another. */
function localComputer() {
  const repo = mkdtempSync(join(tmpdir(), "undo-repo-"));
  const work = mkdtempSync(join(tmpdir(), "undo-work-"));
  const local = (text: string) => text.replaceAll("/work/", `${work.replaceAll("\\", "/")}/`);
  const computer: Computer = {
    id: "sb_undo",
    workdir: repo,
    async run(command) {
      if (command.startsWith("sync ")) return { code: 0, output: "" };
      const result = spawnSync(local(command), { cwd: repo, shell: process.platform === "win32" ? "bash" : "/bin/sh", encoding: "utf8" });
      return { code: result.status ?? 1, output: `${result.stdout}${result.stderr}` };
    },
    async writeFile(path, content) {
      writeFileSync(local(path), content);
    },
    async readFile() {
      return null;
    },
    async tunnel() {
      return "";
    },
    async shutdown() {},
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  return { computer, repo, git };
}

describe("undoing a cloud run", () => {
  it("puts back the run's own changes in a commit, and keeps what changed since", async () => {
    const { computer, repo, git } = localComputer();
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    git("config", "core.autocrlf", "false");
    writeFileSync(join(repo, "App.tsx"), "hello\n");
    writeFileSync(join(repo, "README.md"), "readme\n");
    git("add", "-A");
    git("commit", "-qm", "start");
    const start = git("rev-parse", "HEAD");
    // The run: edits both files and creates one.
    writeFileSync(join(repo, "App.tsx"), "hello world\n");
    writeFileSync(join(repo, "README.md"), "readme, by the run\n");
    writeFileSync(join(repo, "new.css"), "body {}\n");
    git("add", "-A");
    git("commit", "-qm", "the run");
    const end = git("rev-parse", "HEAD");
    // A later run changed README.md again.
    writeFileSync(join(repo, "README.md"), "readme, by a later run\n");
    git("commit", "-qam", "later");

    const result = await undoInCloud(computer, { task: "make the bakery page" }, start, end);
    expect(result).toEqual({ restored: ["App.tsx", "new.css"], kept: ["README.md"] });
    expect(readFileSync(join(repo, "App.tsx"), "utf8")).toBe("hello\n");
    expect(existsSync(join(repo, "new.css"))).toBe(false);
    expect(readFileSync(join(repo, "README.md"), "utf8")).toBe("readme, by a later run\n");
    expect(git("log", "-1", "--format=%s")).toBe("Undo: Make the bakery page");
    expect(git("status", "--porcelain")).toBe("");
    // Real git and shell processes: slow on Windows while the whole suite runs.
  }, 30_000);
});
