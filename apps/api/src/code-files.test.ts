import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { fileFromSnapshot, snapshotProject } from "./code-files.js";
import type { CommandResult, Computer } from "./computer.js";

vi.mock("./db/client.js", () => ({ getDb: () => ({}) }));

async function zipOf(files: Record<string, string>) {
  const zip = new JSZip();
  for (const [path, text] of Object.entries(files)) zip.file(path, text);
  return zip.generateAsync({ type: "nodebuffer" });
}

/** A sandbox whose project lists `listed`, and whose zip step produced `zip` and `manifest`. */
function fakeComputer(options: { listed: string[]; zip: Buffer; manifest: { path: string; size: number }[]; zipFails?: boolean; zipBytes?: number }) {
  const written: Record<string, string> = {};
  const commands: string[] = [];
  const files: Record<string, string> = {
    "/work/snapshot/listed": options.listed.join("\0"),
    "/work/snapshot/files.json": JSON.stringify(options.manifest),
    "/work/snapshot/files.b64": options.zip.toString("base64"),
  };
  const computer = {
    workdir: "/work/projects/bakery",
    async run(command: string): Promise<CommandResult> {
      commands.push(command);
      if (command.startsWith("python3 ")) return { code: options.zipFails ? 1 : 0, output: options.zipFails ? "Traceback: boom" : "" };
      if (command.startsWith("stat -c%s")) return { code: 0, output: String(options.zipBytes ?? options.zip.length) };
      return { code: 0, output: "" };
    },
    async readFile(path: string) {
      return files[path] ?? null;
    },
    async writeFile(path: string, content: string) {
      written[path] = content;
    },
  } as unknown as Computer;
  return { computer, written, commands };
}

describe("keeping a project's files after a run", () => {
  it("zips the source only, brings the zip back whole, and saves it with the list", async () => {
    const zip = await zipOf({ "src/App.tsx": "export default function App() {}", "README.md": "# Bakery" });
    const manifest = [{ path: "src/App.tsx", size: 32 }, { path: "README.md", size: 8 }];
    const { computer, written, commands } = fakeComputer({ listed: ["src/App.tsx", "README.md", "node_modules/react/index.js", "dist/index.html"], zip, manifest });
    const save = vi.fn();
    await snapshotProject(computer, { projectId: "p1", runId: "r1", commit: "abc" }, save);
    expect(written["/work/snapshot/keep"]).toBe("src/App.tsx\0README.md");
    expect(commands.some((c) => c.includes("git ls-files -co --exclude-standard -z"))).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    const [projectId, values] = save.mock.calls[0]!;
    expect(projectId).toBe("p1");
    expect(values).toMatchObject({ runId: "r1", commit: "abc", files: manifest, archiveBytes: zip.length });
    expect(Buffer.compare(values.archive, zip)).toBe(0);
    // Nothing of the snapshot's working files is left in the sandbox.
    expect(commands.at(-1)).toBe("rm -rf /work/snapshot");
  });

  it("keeps only the list when the zip is too big to store", async () => {
    const zip = await zipOf({ "a.txt": "a" });
    const { computer } = fakeComputer({ listed: ["a.txt"], zip, manifest: [{ path: "a.txt", size: 1 }], zipBytes: 16 * 1024 * 1024 });
    const save = vi.fn();
    await snapshotProject(computer, { projectId: "p1", runId: null, commit: null }, save);
    expect(save.mock.calls[0]![1]).toMatchObject({ archive: null, archiveBytes: 0, files: [{ path: "a.txt", size: 1 }] });
  });

  it("never throws, so a run can't fail because its files weren't kept", async () => {
    const { computer } = fakeComputer({ listed: ["a.txt"], zip: Buffer.alloc(0), manifest: [], zipFails: true });
    const save = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(snapshotProject(computer, { projectId: "p1", runId: null, commit: null }, save)).resolves.toBeUndefined();
    expect(save).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("code_snapshot_failed", expect.objectContaining({ projectId: "p1" }));
    warn.mockRestore();
  });
});

describe("reading a file back", () => {
  it("gives the bytes of a file the snapshot lists, and nothing else", async () => {
    const archive = await zipOf({ "src/App.tsx": "hello", "secret.env": "x" });
    const snapshot = { files: [{ path: "src/App.tsx", size: 5 }], archive, createdAt: new Date(1) };
    const read = await fileFromSnapshot("p2", snapshot, "src/App.tsx");
    expect("bytes" in read && read.bytes.toString()).toBe("hello");
    // In the zip, but not in the list: never served.
    expect(await fileFromSnapshot("p2", snapshot, "secret.env")).toEqual({ error: "NOT_FOUND" });
    expect(await fileFromSnapshot("p2", snapshot, "../../etc/passwd")).toEqual({ error: "NOT_FOUND" });
  });

  it("says when a file is too big to show, or the zip wasn't kept", async () => {
    expect(await fileFromSnapshot("p3", { files: [{ path: "big.json", size: 3 * 1024 * 1024 }], archive: Buffer.alloc(1), createdAt: new Date(1) }, "big.json")).toEqual({ error: "TOO_BIG" });
    expect(await fileFromSnapshot("p4", { files: [{ path: "a.ts", size: 1 }], archive: null, createdAt: new Date(1) }, "a.ts")).toEqual({ error: "NO_ARCHIVE" });
    expect(await fileFromSnapshot("p5", null, "a.ts")).toEqual({ error: "NOT_FOUND" });
  });
});
