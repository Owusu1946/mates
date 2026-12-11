/**
 * What the terminal drawer offers to run in a project folder (T3 Code's project scripts in a
 * terminal, apps/web/src/lib/projectScriptTerminal.ts): the project's own scripts from
 * .mates/project.json, or else package.json's, run with the folder's package manager.
 */

export type ProjectScript = { name: string; command: string };

/** package.json scripts worth a click, first in this order; the rest follow as they are. */
const FIRST = ["dev", "start", "test", "build", "lint", "typecheck"];
const MAX_SCRIPTS = 12;

/** The package manager a folder uses, from its lockfile. */
export function managerFor(files: string[]): "pnpm" | "yarn" | "bun" | "npm" {
  if (files.includes("pnpm-lock.yaml")) return "pnpm";
  if (files.includes("yarn.lock")) return "yarn";
  if (files.includes("bun.lock") || files.includes("bun.lockb")) return "bun";
  return "npm";
}

const label = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export function projectScripts(projectJson: unknown, packageJson: unknown, files: string[]): ProjectScript[] {
  const own = (projectJson as { scripts?: unknown } | null)?.scripts;
  if (Array.isArray(own)) {
    const scripts = own.flatMap((script) => {
      const { name, command } = (script ?? {}) as { name?: unknown; command?: unknown };
      return typeof name === "string" && typeof command === "string" && name.trim() && command.trim() ? [{ name: name.trim(), command: command.trim() }] : [];
    });
    if (scripts.length) return scripts.slice(0, MAX_SCRIPTS);
  }
  const defined = (packageJson as { scripts?: unknown } | null)?.scripts;
  if (!defined || typeof defined !== "object") return [];
  const names = Object.entries(defined as Record<string, unknown>).filter(([, value]) => typeof value === "string" && value.trim()).map(([name]) => name);
  const ordered = [...FIRST.filter((name) => names.includes(name)), ...names.filter((name) => !FIRST.includes(name) && !/^(pre|post)/.test(name))];
  const manager = managerFor(files);
  return ordered.slice(0, MAX_SCRIPTS).map((name) => ({ name: label(name), command: manager === "npm" ? `npm run ${name}` : `${manager} run ${name}` }));
}

/** A terminal's id, as the page makes them: short, plain, and the same in every message. */
export const validTerminalId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id);
