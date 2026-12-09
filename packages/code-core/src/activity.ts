import type { CodeItem } from "./items.js";

/** The cloud sandbox's work folders: a repo's clone, or a project on its volume. */
const CLOUD_ROOT = /^\/work\/(?:repo|projects\/[^/]+)\//;

/** A path as the repo sees it: the coder reports them from the computer's root. */
function inRepo(path: string, root?: string) {
  if (!root) return path.replace(CLOUD_ROOT, "");
  const normal = path.replaceAll("\\", "/");
  const base = `${root.replaceAll("\\", "/").replace(/\/$/, "")}/`;
  return normal.toLowerCase().startsWith(base.toLowerCase()) ? normal.slice(base.length) : normal;
}

/**
 * One line for the run's card, which still shows a short activity list (phones before the
 * timeline), the same wherever the run happens. `root` is the run's folder on your computer.
 */
export function activityFor(item: CodeItem, root?: string): string | null {
  if (item.status !== "running" && item.status !== "waiting") return null;
  switch (item.type) {
    case "command_execution":
      return `Running ${item.input.split("\n")[0]!.slice(0, 120)}`;
    case "file_change":
      return `Editing ${inRepo(item.fileName, root)}`;
    case "file_search":
      return item.pattern ? `Searching for ${item.pattern.slice(0, 80)}` : "Searching the code";
    case "web_search":
      return "Looking something up";
    case "approval":
      return "Waiting for your OK";
    case "dynamic_tool":
      return item.toolName === "read" && item.title?.startsWith("Read ") ? `Reading ${inRepo(item.title.slice(5), root)}` : item.title;
    default:
      return null;
  }
}
