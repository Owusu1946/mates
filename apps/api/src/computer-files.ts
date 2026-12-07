import type { Desktop } from "./desktop/types.js";


export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_FILES = 10;
const FOLDERS = ["Shared", "Desktop", "Documents", "Downloads"] as const;

export type FoundFile = { path: string; name: string; size: number };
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

export function fileType(name: string): string | null {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? TYPES[name.slice(dot + 1).toLowerCase()] ?? null : null;
}

export function allowedPath(path: string): boolean {
  if (!path.startsWith("/") || path.includes("\0") || path.includes("\n")) return false;
  const parts = path.split("/").slice(1);
  if (parts.some((part) => !part || part === "." || part === ".." || part.startsWith("."))) return false;
  const home = parts[0] === "home" ? 2 : parts[0] === "root" ? 1 : -1;
  return home > 0 && parts.length > home + 1 && (FOLDERS as readonly string[]).includes(parts[home]!);
}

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
      if (bytes.includes(0)) return false;
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        return true;
      } catch {
        return false;
      }
  }
}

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

const quote = (text: string) => `'${text.replace(/'/g, `'"'"'`)}'`;

export async function newFiles(desktop: Pick<Desktop, "exec">, since: Date): Promise<FoundFile[]> {
  const folders = FOLDERS.map((folder) => `"$HOME/${folder}"`).join(" ");
  const seconds = Math.floor(since.getTime() / 1000);
  const result = await desktop.exec(`find -P ${folders} -maxdepth 3 -type f ! -name '.*' ! -path '*/.*' -newermt @${seconds} -printf '%s\\t%p\\n' 2>/dev/null | head -n 50`, 30);
  return parseFound(result.output);
}

async function noLinks(desktop: Pick<Desktop, "exec">, path: string) {
  const result = await desktop.exec(`realpath -e -- ${quote(path)}`, 15);
  return result.code === 0 && result.output.trim() === path;
}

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
