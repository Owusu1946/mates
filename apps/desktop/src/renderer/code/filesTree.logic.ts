import type { ProjectFile } from "@muse-clone/code-core/files";

/**
 * A project's files as a tree, the way T3 Code's file explorer lists them (apps/mobile
 * features/files/fileTree.ts): folders first, names in natural order (2 before 10), and a folder
 * that holds just one folder shown as one row ("src/components").
 */

export type FileNode =
  | { kind: "dir"; name: string; path: string; files: number; children: FileNode[] }
  | { kind: "file"; name: string; path: string; size: number };

type Dir = { dirs: Map<string, Dir>; files: ProjectFile[] };

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function build(dir: Dir, prefix: string): FileNode[] {
  const folders = [...dir.dirs.entries()]
    .sort(([a], [b]) => names.compare(a, b))
    .map(([name, child]) => {
      let label = name;
      let path = `${prefix}${name}`;
      let inner = child;
      // A folder holding only one folder reads as one row.
      while (inner.files.length === 0 && inner.dirs.size === 1) {
        const [nextName, next] = [...inner.dirs.entries()][0]!;
        label = `${label}/${nextName}`;
        path = `${path}/${nextName}`;
        inner = next;
      }
      const children = build(inner, `${path}/`);
      return { kind: "dir" as const, name: label, path, files: count(children), children };
    });
  const files = [...dir.files].sort((a, b) => names.compare(fileName(a.path), fileName(b.path))).map((file) => ({ kind: "file" as const, name: fileName(file.path), path: file.path, size: file.size }));
  return [...folders, ...files];
}

const count = (nodes: FileNode[]): number => nodes.reduce((sum, node) => sum + (node.kind === "file" ? 1 : node.files), 0);
export const fileName = (path: string) => path.split("/").pop() || path;

/** The tree of `files`; with a `query`, only files whose path holds it (any case), with their folders. */
export function buildFilesTree(files: ProjectFile[], query = ""): FileNode[] {
  const needle = query.trim().toLowerCase();
  const root: Dir = { dirs: new Map(), files: [] };
  for (const file of files) {
    if (needle && !file.path.toLowerCase().includes(needle)) continue;
    const parts = file.path.split("/");
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      let next = dir.dirs.get(part);
      if (!next) dir.dirs.set(part, (next = { dirs: new Map(), files: [] }));
      dir = next;
    }
    dir.files.push(file);
  }
  return build(root, "");
}

/** "1.2 KB", "3 MB": a file's size, short. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
