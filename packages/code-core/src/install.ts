import { createHash } from "node:crypto";

/**
 * Whether a project's dependencies need installing again: a stamp of the files that decide them,
 * kept in node_modules after an install. The same stamp means the install would change nothing,
 * so a run skips it (a cloud project's node_modules lives on its volume; a folder's on your disk).
 */

/** Where the stamp is kept: inside node_modules, so removing node_modules removes it too. */
export const INSTALL_STAMP = "node_modules/.mates-install";

/** The files whose contents decide what an install puts in node_modules. */
export const INSTALL_INPUTS = ["package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "yarn.lock", "bun.lock", "bun.lockb", ".npmrc"] as const;

/** Package managers whose installs fill node_modules; others (pip) are never skipped. */
export const STAMPED_MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);

/** A stamp of those files, by name and contents; a file that isn't there counts as missing. */
export function installStamp(files: Partial<Record<(typeof INSTALL_INPUTS)[number], string | null>>): string {
  const hash = createHash("sha256");
  for (const name of INSTALL_INPUTS) hash.update(`${name}\0${files[name] ?? "\u0001missing"}\0`);
  return hash.digest("hex");
}

/** Whether to skip: same manager, a stamp on record, and the same files as when it was made. */
export function installUpToDate(manager: string, recorded: string | null, current: string): boolean {
  return STAMPED_MANAGERS.has(manager) && recorded?.trim() === current;
}
