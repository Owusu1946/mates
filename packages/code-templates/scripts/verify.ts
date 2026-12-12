/**
 * Builds every template from scratch in a temporary folder, installs it, and runs its checks, so a
 * template that no longer starts (a scaffolder changed, a version moved) fails here first.
 *
 *   pnpm --filter @muse-clone/code-templates verify            all templates
 *   pnpm --filter @muse-clone/code-templates verify expo       one
 */
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { projectChecks, scaffold, TEMPLATES } from "../src/index.js";

const only = process.argv.slice(2);
const failures: string[] = [];
const root = mkdtempSync(join(tmpdir(), "mates-templates-"));

for (const template of TEMPLATES.filter((item) => !only.length || only.includes(item.id))) {
  const folder = join(root, `my-${template.id}`);
  mkdirSync(folder);
  const run = (command: string) => {
    console.log(`  $ ${command}`);
    execSync(command, { cwd: folder, stdio: "inherit", shell: process.platform === "win32" ? "bash" : "/bin/bash", env: { ...process.env, CI: "1" } });
  };
  console.log(`\n▶ ${template.id}`);
  try {
    const steps = scaffold(template, { name: `My ${template.name}`, author: { name: "Mates", email: "mates@example.com" } });
    for (const command of steps.commands) run(command);
    for (const [path, content] of Object.entries(steps.files)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), content);
    }
    for (const command of steps.commit) run(command);
    for (const script of template.project.scripts.filter((item) => item.runOnWorktreeCreate)) run(script.command);
    for (const check of projectChecks(template.project)) run(check.command);
    // A project that can be built should build.
    for (const build of template.project.scripts.filter((item) => item.icon === "build")) run(build.command);
    console.log(`✔ ${template.id}`);
  } catch {
    failures.push(template.id);
    console.log(`✘ ${template.id}`);
  }
}

rmSync(root, { recursive: true, force: true });
if (failures.length) {
  console.error(`\nFailed: ${failures.join(", ")}`);
  process.exit(1);
}
console.log("\nEvery template starts, installs and passes its checks.");
