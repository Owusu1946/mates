/**
 * A cloud project's files as people can see and take them: the source, without dependencies,
 * build output or Git's own folder. A run saves them when it finishes (its sandbox is still open),
 * so browsing and downloading never need a computer started (apps/api code-files.ts). Pure, with
 * no Node or DOM, so the desktop shows files by the same rules.
 */

export type ProjectFile = { path: string; size: number };

/** Folders never kept, at any depth, even when a project forgets to ignore them. */
export const SNAPSHOT_SKIP = ["node_modules", ".git", "dist", "build", ".next", ".expo", ".vite", ".turbo", "coverage", "out", ".vercel", ".cache"] as const;
const SKIP = new Set<string>(SNAPSHOT_SKIP);

/** A zip bigger than this isn't kept: the file list still is. */
export const SNAPSHOT_ARCHIVE_LIMIT = 15 * 1024 * 1024;
/** A file bigger than this is offered as a download rather than shown. */
export const VIEW_LIMIT = 2 * 1024 * 1024;

/** The paths worth keeping, from `git ls-files -co --exclude-standard -z`: no skipped folder, nothing odd. */
export function snapshotPaths(listed: string[]): string[] {
  const kept = new Set<string>();
  for (const raw of listed) {
    const path = raw.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!path || !isSafePath(path)) continue;
    if (path.split("/").some((part) => SKIP.has(part))) continue;
    kept.add(path);
  }
  return [...kept];
}

/** A relative path inside the project: no `..`, no absolute path, no empty or odd parts. */
export function isSafePath(path: string): boolean {
  if (!path || path.length > 1_000 || path.startsWith("/") || /^[A-Za-z]:/.test(path) || path.includes("\0")) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/**
 * Zips the listed files in the sandbox (python3 is in the image): deflated, only regular files
 * (a symlink could point outside the project), and a manifest of what went in with its size.
 * Arguments: the NUL-separated list, the zip to write, the manifest to write.
 */
export const SNAPSHOT_ZIP_SCRIPT = String.raw`
import json, os, sys, zipfile
listed, out, manifest = sys.argv[1], sys.argv[2], sys.argv[3]
with open(listed, "rb") as f:
    paths = [p.decode("utf-8", "surrogateescape") for p in f.read().split(b"\0") if p]
kept = []
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for path in paths:
        if os.path.islink(path) or not os.path.isfile(path):
            continue
        z.write(path, path)
        kept.append({"path": path, "size": os.path.getsize(path)})
with open(manifest, "w") as f:
    json.dump(kept, f)
`;

export type FileKind = "code" | "markdown" | "image" | "other";

const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "avif", "bmp"]);
const BINARY = new Set(["pdf", "zip", "gz", "tgz", "tar", "woff", "woff2", "ttf", "otf", "eot", "mp3", "mp4", "mov", "wav", "ogg", "webm", "exe", "dll", "so", "dylib", "wasm", "lockb", "bin", "db", "sqlite", "psd", "ai", "sketch", "fig"]);

const extension = (path: string) => {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

/** How a file is shown: highlighted code (any text), rendered Markdown, an image, or just a download. */
export function fileKind(path: string, size: number): FileKind {
  const ext = extension(path);
  if (IMAGE.has(ext)) return size <= VIEW_LIMIT ? "image" : "other";
  if (BINARY.has(ext) || size > VIEW_LIMIT) return "other";
  if (ext === "md" || ext === "mdx" || ext === "markdown") return "markdown";
  return "code";
}

/** An image's type, for showing it from its bytes. */
export function imageType(path: string): string {
  const ext = extension(path);
  if (ext === "svg") return "image/svg+xml";
  if (ext === "jpg") return "image/jpeg";
  if (ext === "ico") return "image/x-icon";
  return `image/${ext}`;
}
