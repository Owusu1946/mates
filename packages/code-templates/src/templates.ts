import type { ProjectConfig } from "./project.js";

/**
 * What a new project can start from. A template is a recipe, not a copy: the official scaffolder at a
 * pinned version, a few commands that add a test, then our files. Nothing to keep in step by hand,
 * and the same recipe runs in the cloud sandbox and on your computer.
 *
 * Every recipe runs in an empty folder named for the project, with Node 22 and Python 3 on the path.
 * `pnpm --filter @muse-clone/code-templates verify` builds each one from scratch and runs its checks.
 */
export type TemplateId = "vite-react" | "nextjs" | "expo" | "node-api" | "python" | "blank";

export type Template = {
  id: TemplateId;
  name: string;
  /** One line for the picker. */
  description: string;
  /** What the mate looks for in a request ("a landing page", "an app for my phone"). */
  goodFor: string;
  /** Shell commands, in order, in the empty project folder. */
  create: string[];
  /** Files written after `create`, replacing any already there. */
  files: (name: string) => Record<string, string>;
  project: ProjectConfig;
  /**
   * How it goes live when published (apps/api code-sites.ts): Vercel builds the source with this
   * framework preset; null lets Vercel detect it. Absent when it isn't a website.
   */
  site?: { framework: "vite" | "nextjs" | null; outputDirectory?: string };
};

// Scaffolders, pinned: a new version can change what a template makes, so bump them on purpose.
const CREATE_VITE = "create-vite@9.4.0";
const CREATE_NEXT_APP = "create-next-app@16.5.1";
const CREATE_EXPO_APP = "create-expo-app@5.0.0";
const VITEST = "^5.1.2";
const TYPESCRIPT = "6.0.3";

const install = { name: "Install", command: "npm install", icon: "configure", runOnWorktreeCreate: true } as const;

/** A first test that passes, so the project has somewhere to start testing from. */
const sumTest = (from: string) => `import { describe, expect, it } from "vitest";
import { sum } from "${from}";

describe("sum", () => {
  it("adds two numbers", () => {
    expect(sum(2, 3)).toBe(5);
  });
});
`;
const SUM = `export function sum(a: number, b: number) {
  return a + b;
}
`;

export const TEMPLATES: Template[] = [
  {
    id: "vite-react",
    name: "Website",
    description: "A fast single-page site with React and Vite.",
    goodFor: "landing pages, portfolios, dashboards and other sites that don't need a server",
    create: [
      `npx -y ${CREATE_VITE} . --template react-ts --no-interactive`,
      `npm pkg set devDependencies.vitest="${VITEST}" scripts.test="vitest run" scripts.typecheck="tsc -b"`,
    ],
    files: () => ({ "src/lib/sum.ts": SUM, "src/lib/sum.test.ts": sumTest("./sum") }),
    project: {
      scripts: [
        install,
        { name: "Dev", command: "npm run dev -- --host 0.0.0.0 --port 5173", icon: "play", previewUrl: "http://localhost:5173", autoOpenPreview: true, stopOnSettle: true },
        { name: "Build", command: "npm run build", icon: "build" },
        { name: "Typecheck", command: "npm run typecheck", icon: "lint" },
        { name: "Test", command: "npm test", icon: "test" },
      ],
    },
    site: { framework: "vite", outputDirectory: "dist" },
  },
  {
    id: "nextjs",
    name: "Full-stack web app",
    description: "Next.js with pages, API routes and Tailwind.",
    goodFor: "web apps with accounts, forms, a database or API routes",
    create: [
      `npx -y ${CREATE_NEXT_APP} . --ts --app --tailwind --no-src-dir --import-alias "@/*" --use-npm --skip-install --disable-git --no-eslint --yes`,
      // vitest needs @types/node 22.12 or later (Next.js starts on 20); Next's route types
      // (LayoutProps, PageProps) come from `next typegen`, so typecheck makes them first.
      `npm pkg set devDependencies.vitest="${VITEST}" devDependencies.@types/node="^22.12.0" scripts.test="vitest run" scripts.typecheck="next typegen && tsc --noEmit"`,
    ],
    files: () => ({ "lib/sum.ts": SUM, "lib/sum.test.ts": sumTest("./sum") }),
    project: {
      scripts: [
        install,
        { name: "Dev", command: "npm run dev -- --hostname 0.0.0.0 --port 3000", icon: "play", previewUrl: "http://localhost:3000", autoOpenPreview: true, stopOnSettle: true },
        { name: "Build", command: "npm run build", icon: "build" },
        { name: "Typecheck", command: "npm run typecheck", icon: "lint" },
        { name: "Test", command: "npm test", icon: "test" },
      ],
    },
    site: { framework: "nextjs" },
  },
  {
    id: "expo",
    name: "Mobile app",
    description: "An Expo app for iPhone, Android and the web, with Expo Router.",
    goodFor: "apps for phones and tablets",
    create: [
      `npx -y ${CREATE_EXPO_APP} . --template default --no-install --yes`,
      // Expo's own way to clear the example screens, answering "delete them".
      "echo n | node scripts/reset-project.js",
      "rm -rf scripts && npm pkg delete scripts.reset-project",
      `npm pkg set scripts.typecheck="tsc --noEmit"`,
    ],
    files: () => ({}),
    project: {
      scripts: [
        install,
        { name: "Dev", command: "npx expo start --web --port 8081", icon: "play", previewUrl: "http://localhost:8081", autoOpenPreview: true, stopOnSettle: true },
        { name: "Typecheck", command: "npm run typecheck", icon: "lint" },
      ],
    },
  },
  {
    id: "node-api",
    name: "API",
    description: "A small TypeScript API with Hono, with tests.",
    goodFor: "backends, webhooks and APIs other apps call",
    create: [],
    files: (name) => ({
      "package.json": `${JSON.stringify(
        {
          name: npmName(name),
          private: true,
          type: "module",
          scripts: { dev: "tsx watch src/index.ts", start: "tsx src/index.ts", typecheck: "tsc --noEmit", test: "vitest run" },
          dependencies: { "@hono/node-server": "^2.1.11", hono: "^5.0.0" },
          devDependencies: { "@types/node": "^22.0.0", tsx: "^4.23.15", typescript: TYPESCRIPT, vitest: VITEST },
        },
        null,
        2,
      )}\n`,
      "tsconfig.json": `${JSON.stringify({ compilerOptions: { target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext", strict: true, skipLibCheck: true, noEmit: true, types: ["node"] }, include: ["src"] }, null, 2)}\n`,
      "src/app.ts": `import { Hono } from "hono";

export const app = new Hono();

app.get("/", (c) => c.json({ ok: true }));
`,
      "src/index.ts": `import { serve } from "@hono/node-server";
import { app } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () => console.log(\`Listening on http://localhost:\${port}\`));
`,
      "src/app.test.ts": `import { describe, expect, it } from "vitest";
import { app } from "./app.js";

describe("GET /", () => {
  it("answers", async () => {
    const response = await app.request("/");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});
`,
      ".gitignore": "node_modules\n.env\n",
    }),
    project: {
      scripts: [
        install,
        { name: "Dev", command: "npm run dev", icon: "play", previewUrl: "http://localhost:3000", stopOnSettle: true },
        { name: "Typecheck", command: "npm run typecheck", icon: "lint" },
        { name: "Test", command: "npm test", icon: "test" },
      ],
    },
  },
  {
    id: "python",
    name: "Python",
    description: "A Python project with pytest.",
    goodFor: "scripts, data work and automation",
    create: [],
    files: (name) => ({
      "pyproject.toml": `[project]
name = "${npmName(name)}"
version = "0.1.0"
requires-python = ">=3.11"
dependencies = []

[dependency-groups]
dev = ["pytest>=8"]
`,
      "main.py": `def sum(a: int, b: int) -> int:
    return a + b


if __name__ == "__main__":
    print(sum(2, 3))
`,
      "test_main.py": `from main import sum


def test_sum():
    assert sum(2, 3) == 5
`,
      ".gitignore": "__pycache__/\n.venv/\n.pytest_cache/\n",
    }),
    project: {
      scripts: [
        // Debian (the cloud computer) refuses system-wide pip installs (PEP 668) unless told; a
        // throwaway sandbox is the place to allow it. Ignored where it isn't needed.
        { name: "Install", command: "PIP_BREAK_SYSTEM_PACKAGES=1 python3 -m pip install --quiet pytest", icon: "configure", runOnWorktreeCreate: true },
        { name: "Run", command: "python3 main.py", icon: "play" },
        { name: "Test", command: "python3 -m pytest -q", icon: "test" },
      ],
    },
  },
  {
    id: "blank",
    name: "Blank",
    description: "An empty project: a README and an icon.",
    goodFor: "anything else, when no other starting point fits",
    create: [],
    // T3 Code's new project (apps/server/src/project/ManagedProjectFolders.ts, `scaffoldRepository`).
    files: (name) => ({ "README.md": `<img src="assets/icon.svg" width="64" height="64" alt="">\n\n# ${name}\n`, "assets/icon.svg": projectIcon(name) }),
    project: { scripts: [] },
    // Whatever the mate made in it: plain HTML is served as it is, anything else Vercel detects.
    site: { framework: null },
  },
];

export const templateById = (id: string) => TEMPLATES.find((template) => template.id === id) ?? null;

/** A folder and package name from a project's name: lowercase words joined by dashes (T3 Code's `folderWords`). */
export function npmName(name: string) {
  return (
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .slice(0, 5)
      .join("-")
      .slice(0, 48)
      .replace(/-+$/, "") || "project"
  );
}

// T3 Code's `ICON_BACKGROUNDS`: the same name always gets the same colour.
const ICON_BACKGROUNDS = ["#dc2626", "#ea580c", "#d97706", "#16a34a", "#059669", "#0d9488", "#0891b2", "#0284c7", "#2563eb", "#4f46e5", "#7c3aed", "#9333ea", "#c026d3", "#db2777", "#e11d48"];

const escapeXml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** The project's initials on a coloured square (T3 Code's `namedProjectIconSvg`). */
export function projectIcon(name: string) {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const initials =
    words
      .slice(0, 2)
      .map((word) => Array.from(word)[0] ?? "")
      .join("")
      .toUpperCase() ||
    Array.from(name.trim())[0] ||
    "?";
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const background = ICON_BACKGROUNDS[hash % ICON_BACKGROUNDS.length];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`,
    `  <rect width="64" height="64" rx="14" fill="${background}"/>`,
    `  <text x="32" y="32" dy="0.35em" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="${initials.length > 1 ? 26 : 32}" font-weight="600" fill="#ffffff">${escapeXml(initials)}</text>`,
    `</svg>`,
    "",
  ].join("\n");
}
