import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, normalizePath } from "vite";
import type { Plugin } from "vite";

const fromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url));

function browserCsp(value: string): Plugin {
  return {
    name: "mates-browser-csp",
    transformIndexHtml: (html) => html.replace("__MATES_CSP__", value),
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, fromHere("."), "VITE_");
  const apiOrigin = (() => {
    try {
      return env.VITE_API_URL ? new URL(env.VITE_API_URL).origin : "";
    } catch {
      return "";
    }
  })();
  const clerkOrigin = env.VITE_CLERK_FRONTEND_API_HOST ? `https://${env.VITE_CLERK_FRONTEND_API_HOST}` : "";
  const serving = command === "serve";
  const challenges = "https://challenges.cloudflare.com https://*.protect.clerk.com";
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${serving ? "'unsafe-inline'" : ""} ${clerkOrigin} ${challenges}`,
    "style-src 'self' 'unsafe-inline'",
    // Integration catalogue logos are public HTTPS images.
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    `connect-src 'self' ${serving ? "ws://localhost:* ws://127.0.0.1:*" : ""} ${clerkOrigin} ${apiOrigin} ${apiOrigin.replace(/^http/, "ws")} https://*.protect.clerk.com https://clerk-telemetry.com`,
    "worker-src 'self' blob:",
    `frame-src ${challenges} ${apiOrigin}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
  return {
    root: fromHere("src/browser"),
    envDir: fromHere("."),
    base: "/",
    plugins: [react({ compiler: true }), tailwindcss(), browserCsp(policy), {
      name: "mates-launch-style",
      transformIndexHtml(html) {
        return serving ? html.replace(/href="(?:\.\.\/renderer|\/renderer)\/launch\.css"/, `href="/@fs/${normalizePath(fromHere("src/renderer/launch.css")).replace(/^\//, "")}?direct"`) : html;
      },
    }],
    resolve: {
      alias: {
        "./auth/clerk.tsx": fromHere("src/renderer/auth/clerk.browser.tsx"),
        "../auth/clerk.tsx": fromHere("src/renderer/auth/clerk.browser.tsx"),
        "./clerk.tsx": fromHere("src/renderer/auth/clerk.browser.tsx"),
      },
    },
    server: { host: "0.0.0.0", headers: { "Content-Security-Policy": "frame-ancestors 'none'", "X-Frame-Options": "DENY" } },
    preview: { headers: { "Content-Security-Policy": "frame-ancestors 'none'", "X-Frame-Options": "DENY" } },
    build: {
      outDir: fromHere("dist/browser"),
      emptyOutDir: true,
    },
  };
});
