import react from "@astrojs/react";
import vercel from "@astrojs/vercel";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://agents.askorin.app",
  integrations: [react()],
  adapter: vercel(),
  build: { inlineStylesheets: "always" },
  compressHTML: true,
  vite: {
    resolve: { dedupe: ["react", "react-dom"] },
    // iPhone 7 tops out at iOS 15: ship syntax and CSS (with -webkit- prefixes) Safari 14 reads.
    build: { target: "safari14", cssTarget: "safari14" },
  },
});
