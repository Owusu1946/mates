/**
 * `.mates/project.json`: a project's scripts, checked in, so every run (and every person) starts the
 * same way. The shape is T3 Code's `t3.json` scripts (docs/user/t3-json.md), field for field.
 */
export type ScriptIcon = "play" | "test" | "lint" | "configure" | "build" | "debug";

export type ProjectScript = {
  name: string;
  /** Run in a shell at the project root. */
  command: string;
  icon?: ScriptIcon;
  /** Runs when a new checkout of the project is made, before the coder starts. */
  runOnWorktreeCreate?: boolean;
  /** Stopped, with everything it started, when the run settles. */
  stopOnSettle?: boolean;
  /** Opened in the preview when the script runs. */
  previewUrl?: string;
  autoOpenPreview?: boolean;
};

export type ProjectConfig = {
  scripts: ProjectScript[];
};

export const PROJECT_FILE = ".mates/project.json";

/** The checks a run makes before it hands work back: the project's test and lint scripts, in order. */
export const projectChecks = (config: ProjectConfig) => config.scripts.filter((script) => script.icon === "test" || script.icon === "lint");

/** Reads `.mates/project.json`, or null when it's missing or isn't one. */
export function readProjectConfig(text: string | null): ProjectConfig | null {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as { scripts?: unknown };
    if (!Array.isArray(parsed.scripts)) return null;
    const scripts = parsed.scripts.filter(
      (script): script is ProjectScript => typeof script === "object" && script !== null && typeof script.name === "string" && typeof script.command === "string" && script.command.trim() !== "",
    );
    // T3 Code allows up to 50 actions per project.
    return { scripts: scripts.slice(0, 50) };
  } catch {
    return null;
  }
}
