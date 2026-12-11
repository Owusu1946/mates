import { describe, expect, it } from "vitest";
import { npmName, packageApp, PROJECT_FILE, projectChecks, projectIcon, readProjectConfig, scaffold, templateById, TEMPLATES } from "./index.js";

const author = { name: "mates[bot]", email: "1+mates[bot]@users.noreply.github.com" };

describe("templates", () => {
  it("each has a unique id and a way to check its work, except blank", () => {
    expect(new Set(TEMPLATES.map((template) => template.id)).size).toBe(TEMPLATES.length);
    for (const template of TEMPLATES.filter((item) => item.id !== "blank")) expect(projectChecks(template.project).length).toBeGreaterThan(0);
  });

  it("scaffolds into the folder, writes its project file, and makes the first commit", () => {
    const steps = scaffold(templateById("vite-react")!, { name: "Bakery site", author });
    expect(steps.commands[0]).toContain("create-vite@");
    expect(readProjectConfig(steps.files[PROJECT_FILE]!)?.scripts.map((script) => script.name)).toEqual(["Install", "Dev", "Build", "Typecheck", "Test"]);
    expect(steps.commit.at(-1)).toContain("Start Bakery site from the Website template");
  });

  it("blank is T3 Code's new project: a README and an icon, nothing to run", () => {
    const steps = scaffold(templateById("blank")!, { name: "Side project", author });
    expect(Object.keys(steps.files).sort()).toEqual(["README.md", "assets/icon.svg"]);
    expect(steps.commands).toEqual([]);
  });

  it("keeps quotes in a name from breaking the commit", () => {
    const steps = scaffold(templateById("blank")!, { name: "Ama's shop", author });
    expect(steps.commit.at(-1)).toContain(String.raw`'Start Ama'\''s shop from the Blank template'`);
  });

  it("publishes only what is a website", () => {
    expect(TEMPLATES.filter((template) => template.site).map((template) => template.id)).toEqual(["vite-react", "nextjs", "blank"]);
    expect(templateById("vite-react")!.site).toEqual({ framework: "vite", outputDirectory: "dist" });
  });

  it("names folders and packages safely", () => {
    expect(npmName("Leaf & Ladle Café!")).toBe("leaf-ladle-cafe");
    expect(npmName("!!!")).toBe("project");
  });

  it("draws the same icon for the same name", () => {
    expect(projectIcon("Leaf & Ladle")).toBe(projectIcon("Leaf & Ladle"));
    expect(projectIcon("Leaf & Ladle")).toContain(">LL<");
  });

  it("reads a project file, ignoring what isn't a script", () => {
    expect(readProjectConfig('{"scripts":[{"name":"Dev","command":"npm run dev"},{"name":"bad"}]}')).toEqual({ scripts: [{ name: "Dev", command: "npm run dev" }] });
    expect(readProjectConfig("not json")).toBeNull();
    expect(readProjectConfig(null)).toBeNull();
  });
});

describe("a folder's app without a project file", () => {
  it("runs its dev script, else start, with the package manager its lockfile names", () => {
    expect(packageApp(JSON.stringify({ scripts: { dev: "vite", start: "node ." } }), ["pnpm-lock.yaml"])).toEqual({ script: { name: "Dev", command: "pnpm run dev", icon: "play" }, port: null });
    expect(packageApp(JSON.stringify({ scripts: { start: "node server.js" } }), [])?.script.command).toBe("npm run start");
  });

  it("is none without a script to run, or without a package.json", () => {
    expect(packageApp(JSON.stringify({ scripts: { test: "vitest" } }), [])).toBeNull();
    expect(packageApp(null, [])).toBeNull();
  });
});
