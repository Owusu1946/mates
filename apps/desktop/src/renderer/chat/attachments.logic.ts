export type AttachmentKind = "image" | "pdf" | "file";

export type Attachment = { id: string; name: string; size: number; kind: AttachmentKind; file: File;   preview?: string };

export type SentFile = { name: string; kind: AttachmentKind; id?: string };

export const MAX_FILES = 4;
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

export function kindOf(name: string, type: string): AttachmentKind {
  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  return "file";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function admitFiles<T extends { name: string; size: number }>(current: { name: string; size: number }[], incoming: T[]): { added: T[]; skipped: string | null } {
  const seen = new Set(current.map((file) => `${file.name}:${file.size}`));
  const room = MAX_FILES - current.length;
  let tooBig = 0;
  const fresh: T[] = [];
  for (const file of incoming) {
    const key = `${file.name}:${file.size}`;
    if (seen.has(key)) continue;
    if (file.size > MAX_FILE_BYTES) {
      tooBig++;
      continue;
    }
    seen.add(key);
    fresh.push(file);
  }
  const added = fresh.slice(0, Math.max(0, room));
  const overflow = fresh.length - added.length;
  const reasons = [
    tooBig > 0 && `${tooBig === 1 ? "1 file is" : `${tooBig} files are`} over ${formatBytes(MAX_FILE_BYTES)}`,
    overflow > 0 && `up to ${MAX_FILES} files a message`,
  ].filter(Boolean);
  return { added, skipped: reasons.length ? `Not added: ${reasons.join(", and ")}.` : null };
}
