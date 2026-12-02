import type { Desktop } from "./desktop/types.js";

/**
 * Files a mate made on the computer, brought back to the chat that asked when its task ends: new
 * files in the user's Shared folder (where mates save), Desktop, Documents and Downloads, of a known type whose bytes match it, up to
 * the attachment limit. Each is copied into the user's private attachments, so the chat never reads
 * the computer itself. Never a link, a hidden file, or anything outside those folders.
 */

/** The attachment store's limit (Neon carries the bytes in one request). */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
/** Enough for any task's results; more is named, not brought back. */
export const MAX_FILES = 10;
const FOLDERS = ["Shared", "Desktop", "Documents", "Downloads"] as const;

export type FoundFile = { path: string; name: string; size: number };
/** On the goal and its card: brought back (with its attachment id), or named with why not. */
export type ComputerFile = { name: string; size: number; id?: string; contentType?: string; skipped?: "too_big" | "type" | "limit" };

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** The content type for a file name, from the allowlist; null for anything else. */
export function fileType(name: string): string | null {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? TYPES[name.slice(dot + 1).toLowerCase()] ?? null : null;
}

/**
 * A path a file may come from: absolute, plain, directly in or below one of the user's four
 * folders, with no `.` or `..` segments and nothing hidden on the way.
 */
export function allowedPath(path: string): boolean {
  if (!path.startsWith("/") || path.includes("\0") || path.includes("\n")) return false;
  const parts = path.split("/").slice(1);
  if (parts.some((part) => !part || part === "." || part === ".." || part.startsWith("."))) return false;
  // /home/<user>/<folder>/...file, or /root/<folder>/...file
  const home = parts[0] === "home" ? 2 : parts[0] === "root" ? 1 : -1;
  return home > 0 && parts.length > home + 1 && (FOLDERS as readonly string[]).includes(parts[home]!);
}

/** Whether a file's first bytes are what its type says, so a renamed program never passes as a PDF. */
export function looksLike(contentType: string, bytes: Uint8Array): boolean {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  switch (contentType) {
    case "application/pdf":
      return starts(0x25, 0x50, 0x44, 0x46, 0x2d);
    case "image/png":
      return starts(0x89, 0x50, 0x4e, 0x47);
    case "image/jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "image/gif":
      return starts(0x47, 0x49, 0x46, 0x38);
    case "image/webp":
      return starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    default:
      if (contentType.startsWith("application/vnd.openxmlformats")) return starts(0x50, 0x4b, 0x03, 0x04);
      // Text: valid UTF-8 with no NUL bytes.
      if (bytes.includes(0)) return false;
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        return true;
      } catch {
        return false;
      }
  }
}

/** `find`'s lines (size, tab, path) as files, keeping only allowed paths. */
export function parseFound(output: string): FoundFile[] {
  return output.split("\n").flatMap((line) => {
    const tab = line.indexOf("\t");
    if (tab < 1) return [];
    const size = Number(line.slice(0, tab));
    const path = line.slice(tab + 1).trim();
    if (!Number.isFinite(size) || size < 0 || !allowedPath(path)) return [];
    return [{ path, name: path.slice(path.lastIndexOf("/") + 1), size }];
  });
}

/** Single-quotes a path for the shell. */
const quote = (text: string) => `'${text.replace(/'/g, `'"'"'`)}'`;

/**
 * New regular files (never links, never hidden) in those folders since `since`. `find -P`
 * doesn't follow links, so a link to somewhere else is neither listed nor walked into.
 */
export async function newFiles(desktop: Pick<Desktop, "exec">, since: Date): Promise<FoundFile[]> {
  const folders = FOLDERS.map((folder) => `"$HOME/${folder}"`).join(" ");
  const seconds = Math.floor(since.getTime() / 1000);
  const result = await desktop.exec(`find -P ${folders} -maxdepth 3 -type f ! -name '.*' ! -path '*/.*' -newermt @${seconds} -printf '%s\\t%p\\n' 2>/dev/null | head -n 50`, 30);
  return parseFound(result.output);
}

/** The file's real path is the path asked for: no link anywhere along it. */
async function noLinks(desktop: Pick<Desktop, "exec">, path: string) {
  const result = await desktop.exec(`realpath -e -- ${quote(path)}`, 15);
  return result.code === 0 && result.output.trim() === path;
}

/**
 * Brings files back: each allowed, real, of a known type, small enough, and whose bytes match its
 * type is saved; the rest are named with why. At most MAX_FILES are read.
 */
export async function collectFiles(
  desktop: Pick<Desktop, "exec" | "readFile">,
  since: Date,
  save: (file: { name: string; contentType: string; bytes: Buffer }) => Promise<string>,
): Promise<ComputerFile[]> {
  if (!desktop.readFile) return [];
  const found = await newFiles(desktop, since);
  const files: ComputerFile[] = [];
  let brought = 0;
  for (const file of found) {
    const contentType = fileType(file.name);
    if (!contentType) {
      files.push({ name: file.name, size: file.size, skipped: "type" });
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      files.push({ name: file.name, size: file.size, skipped: "too_big" });
      continue;
    }
    if (brought >= MAX_FILES) {
      files.push({ name: file.name, size: file.size, skipped: "limit" });
      continue;
    }
    if (!(await noLinks(desktop, file.path))) continue;
    const bytes = await desktop.readFile(file.path);
    if (bytes.length > MAX_FILE_BYTES || !looksLike(contentType, bytes)) {
      files.push({ name: file.name, size: bytes.length, skipped: bytes.length > MAX_FILE_BYTES ? "too_big" : "type" });
      continue;
    }
    const id = await save({ name: file.name, contentType, bytes: Buffer.from(bytes) });
    files.push({ name: file.name, size: bytes.length, id, contentType });
    brought++;
  }
  return files.slice(0, 30);
}
