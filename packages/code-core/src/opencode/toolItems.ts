import { type CodeItem, type FileChange, outputTail } from "../items.js";

/**
 * One opencode tool call as a timeline row, ported from T3 Code's
 * packages/provider-opencode/src/server/toolItems.ts.
 */

type Kind = "command_execution" | "file_change" | "file_search" | "web_search" | "dynamic_tool";

function kindOf(tool: string): Kind {
  const name = tool.toLowerCase();
  if (name.startsWith("mcp__") || name === "todowrite" || name === "read") return "dynamic_tool";
  if (name.includes("bash") || name.includes("shell")) return "command_execution";
  if (name.includes("edit") || name.includes("write") || name.includes("patch")) return "file_change";
  if (name.includes("web") || name === "codesearch" || name === "code_search") return "web_search";
  if (/glob|grep|search|lsp/.test(name)) return "file_search";
  return "dynamic_tool";
}

function text(input: unknown, ...keys: string[]): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  for (const key of keys) {
    const value = (input as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

function number(input: unknown, ...keys: string[]): number | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  for (const key of keys) {
    const value = (input as Record<string, unknown>)[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

/** opencode's shell tool reports success even when the command exits non-zero. */
export function commandFailed(tool: string, metadata: unknown) {
  const exit = number(metadata, "exit", "exitCode");
  return kindOf(tool) === "command_execution" && exit !== undefined && exit !== 0;
}

// apply_patch takes only patch text; the paths it changed arrive in its completed metadata.
function patchChanges(metadata: unknown): FileChange[] {
  const files = (metadata as { files?: unknown } | null | undefined)?.files;
  return (Array.isArray(files) ? files : []).flatMap((file: unknown) => {
    const operation = text(file, "type")?.trim();
    const path = text(file, "filePath")?.trim();
    if (!operation || !path) return [];
    const movePath = text(file, "movePath")?.trim();
    return [movePath ? { operation, path: movePath, oldPath: path } : { operation, path }];
  });
}

function diffStat(diff: string | undefined) {
  if (!diff) return {};
  let additions = 0;
  let deletions = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions++;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
  }
  return { additions, deletions };
}

// Read output comes wrapped in opencode's <path>/<content> envelope; keep only the content.
function readOutput(output: string) {
  const header = /^<path>[^\r\n]+<\/path>\r?\n<type>(directory|file)<\/type>\r?\n/.exec(output);
  if (!header) return output;
  const body = output.slice(header[0].length);
  const envelope = header[1] === "directory" ? /^<entries>\r?\n([\s\S]*?)\r?\n<\/entries>(?=\r?\n|$)/.exec(body) : /^<content>(?:\r?\n)?([\s\S]*?)\r?\n<\/content>(?=\r?\n|$)/.exec(body);
  return envelope ? envelope[1] + body.slice(envelope[0].length) : output;
}

// Search results stay on the wire, so their text is a preview.
const preview = (output: string) => output.slice(0, 8_000);

type Base = Pick<CodeItem, "id" | "turn" | "status" | "title" | "startedAt" | "completedAt">;

/**
 * A file's path as the run's folder sees it (T3 Code's `formatWorkspaceRelativePath`): the coder
 * reports absolute paths, which say where the folder is rather than what changed. Paths outside
 * the folder, or with no folder known, stay as they are.
 */
export function workspacePath(path: string, root: string | undefined) {
  if (!root) return path;
  const slashes = (value: string) => value.replace(/\\/g, "/");
  const file = slashes(path);
  const base = slashes(root).replace(/\/+$/, "");
  // Windows paths compare without case, as Windows does.
  const same = /^[a-z]:\//i.test(base) ? file.toLowerCase().startsWith(`${base.toLowerCase()}/`) : file.startsWith(`${base}/`);
  return same ? file.slice(base.length + 1) : path;
}

/** A created file as a diff, every line added: Git's own form for a new file. */
export function newFileDiff(path: string, content: string) {
  const lines = content.replace(/\n$/, "").split("\n");
  return `--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`;
}

/** A path named from the first of the folder's names it sits under (the folder, or its real path behind a mount). */
const inWorkspace = (path: string, roots: readonly string[]) => roots.reduce((named, root) => (named !== path ? named : workspacePath(path, root)), path);

export function toolItem(base: Base, tool: { name: string; input: Record<string, unknown>; output?: string; metadata?: unknown }, roots: readonly string[] = []): CodeItem {
  const { name, input, output, metadata } = tool;
  switch (kindOf(name)) {
    case "command_execution": {
      const exitCode = number(metadata, "exit", "exitCode");
      return {
        ...base,
        type: "command_execution",
        // A pending call has no input yet: show nothing rather than "{}".
        input: text(input, "command", "cmd") ?? (Object.keys(input).length ? JSON.stringify(input) : ""),
        ...(output === undefined ? {} : { output: outputTail(output) }),
        ...(exitCode === undefined ? {} : { exitCode }),
      };
    }
    case "file_change": {
      const diff = text(metadata, "diff", "patch") ?? (base.status === "failed" && output?.trim() ? output : undefined);
      const changes = name === "apply_patch" ? patchChanges(metadata) : [];
      const fileName = inWorkspace(text(input, "filePath", "path", "file") ?? changes[0]?.path ?? name, roots);
      // `write` creates a whole file and reports no diff: every line of it is new, so the diff is the file.
      const written = diff === undefined && base.status === "completed" ? text(input, "content") : undefined;
      const shown = diff ?? (written === undefined ? undefined : newFileDiff(fileName, written));
      return {
        ...base,
        type: "file_change",
        fileName,
        ...(shown === undefined ? {} : { diff: outputTail(shown), ...diffStat(shown) }),
        ...(changes.length > 1 ? { changes: changes.map((change) => ({ ...change, path: inWorkspace(change.path, roots) })) } : {}),
      };
    }
    case "file_search": {
      const pattern = text(input, "pattern", "query") ?? text(input, "path", "filePath");
      return {
        ...base,
        type: "file_search",
        ...(pattern === undefined ? {} : { pattern }),
        ...(output?.trim() ? { results: [{ fileName: text(input, "path", "filePath") ?? pattern ?? ".", preview: preview(output) }] } : {}),
      };
    }
    case "web_search": {
      const query = text(input, "query", "pattern");
      const url = text(input, "url")?.trim();
      return {
        ...base,
        type: "web_search",
        ...(query === undefined ? {} : { query }),
        ...(url === undefined ? {} : { url }),
        ...(output?.trim() ? { snippet: preview(output) } : {}),
      };
    }
    case "dynamic_tool": {
      const readPath = text(input, "filePath", "path", "file");
      const cleaned = name === "read" && output !== undefined ? readOutput(output) : output;
      return {
        ...base,
        title: name === "read" && readPath ? `Read ${readPath}` : base.title,
        type: "dynamic_tool",
        toolName: name,
        input,
        ...(cleaned === undefined ? {} : { output: outputTail(cleaned) }),
      };
    }
  }
}
