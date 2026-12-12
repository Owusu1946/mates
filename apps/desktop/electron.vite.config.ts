import tailwindcss from "@tailwindcss/vite";
import * as NodeURL from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import { loadEnv, type Plugin } from "vite";

const page = (name: string) => NodeURL.fileURLToPath(new URL(`src/renderer/${name}.html`, import.meta.url));
const main = (name: string) => NodeURL.fileURLToPath(new URL(`src/main/${name}.ts`, import.meta.url));

const originOf = (value: string | undefined) => {
  try {
    return value ? new URL(value).origin : "";
  } catch {
    return "";
  }
};

function contentSecurityPolicy(): Plugin {
  let policy = "";
  return {
    name: "mates-csp",
    configResolved(config) {
      const env = loadEnv(config.mode, config.envDir || process.cwd(), "VITE_");
      const clerk = env.VITE_CLERK_FRONTEND_API_HOST ? `https://${env.VITE_CLERK_FRONTEND_API_HOST}` : "";
      const api = originOf(env.VITE_API_URL);
      const challenges = "https://challenges.cloudflare.com https://*.protect.clerk.com";
      const strict = [
        "default-src 'self'",
        `script-src 'self' ${clerk} ${challenges}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: mates: https://img.clerk.com",
        "font-src 'self'",
        `connect-src 'self' ${clerk} ${api} ${api.replace(/^http/, "ws")} https://*.protect.clerk.com https://clerk-telemetry.com`,
        "worker-src 'self' blob:",
        `frame-src ${challenges} ${api}`,
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
      ]
        .map((directive) => directive.replace(/\s+/g, " ").trim())
        .join("; ");
      const serving = config.command === "serve";
      // Vite's localhost origin needs explicit access to the app's logo proxy for inline SVGs.
      policy = serving ? strict.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' mates://app ws://localhost:*") : strict;
    },
    transformIndexHtml(html) {
      return html.replace("__CSP__", policy);
    },
  };
}

export default defineConfig({
  main: {
    build: {
      outDir: "dist/main",
      // Native packages are never bundled: `dependencies` stay external (electron-vite's default, named
      // here so it isn't lost) and ship from node_modules (electron-builder.yml asarUnpack).
      externalizeDeps: { include: ["@trycua/cua-driver"] },
      // The code host (src/main/code/host) runs in a utility process of its own.
      rolldownOptions: { input: { index: main("index"), codeHost: main("code/host/index") } },
    },
  },
  preload: {
    build: {
      outDir: "dist/preload",
      // Sandboxed preloads can't be ES modules, so this one is CommonJS whatever package.json says.
      rolldownOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  renderer: {
    envDir: NodeURL.fileURLToPath(new URL(".", import.meta.url)),
    plugins: [react({ compiler: true }), tailwindcss(), contentSecurityPolicy()],
    build: {
      outDir: "dist/renderer",
      rolldownOptions: { input: { index: page("index"), summon: page("summon"), notch: page("notch") } },
    },
  },
});
