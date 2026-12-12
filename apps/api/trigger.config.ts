import "./src/load-env.js";
import { defineConfig } from "@trigger.dev/sdk";
import { syncEnvVars } from "@trigger.dev/build/extensions/core";

export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF ?? "proj_eoagsiurjiyczepdfzff",
  runtime: "node",
  dirs: ["./src/trigger"],
  maxDuration: 720,
  retries: { enabledInDev: false, default: { maxAttempts: 1 } },
  processKeepAlive: true,
  build: { extensions: [syncEnvVars(() => {
    const names = ["DATABASE_URL", "DIRECT_DATABASE_URL", "CLERK_SECRET_KEY", "OPENROUTER_API_KEY", "COMPOSIO_API_KEY", "BROWSERBASE_API_KEY", "BROWSERBASE_PROJECT_ID", "PARALLEL_API_KEY", "EXPO_ACCESS_TOKEN", "MODAL_TOKEN_ID", "MODAL_TOKEN_SECRET", "DAYTONA_API_KEY", "DAYTONA_TARGET", "DAYTONA_SNAPSHOT", "COMPUTER_PROVIDER", "E2B_API_KEY", "E2B_TEMPLATE", "E2B_TIMEOUT_MS", "OPENROUTER_PROVISIONING_KEY", "OPENROUTER_CODE_MODEL", "CODE_RUN_LIMIT_USD", "GITHUB_APP_ID", "GITHUB_APP_SLUG", "GITHUB_APP_PRIVATE_KEY", "GITHUB_APP_CLIENT_ID", "GITHUB_APP_CLIENT_SECRET", "SLACK_TOKEN_KEY", "API_PUBLIC_URL", "SITE_URL", "RECALL_API_KEY", "RECALL_REGION", "CALL_TOKEN_SECRET", "DECKS_ENABLED", "DECK_MODEL", "DECK_DAILY_LIMIT", "RIDES_ENABLED", "HABITS_ENABLED",
      "LINQ_API_V3_API_KEY", "LINQ_WEBHOOK_SECRET", "TEXTING_NUMBER", "INWORLD_API_KEY",
      "PC_LINK_SECRET",
      // Live Activities: cloud runs push their progress to the phone from here (src/apns.ts).
      "APNS_KEY_ID", "APNS_PRIVATE_KEY", "APNS_TEAM_ID", "APNS_BUNDLE_ID",
      // Published sites: uploaded to Vercel and given their address from here (src/code-sites.ts).
      "VERCEL_TOKEN", "VERCEL_TEAM_ID", "SITES_DOMAIN", "SITE_PUBLISH_DAILY_LIMIT",
      "USAGE_ENFORCE", "DEFAULT_PLAN",
      ...["STARTER", "PLUS", "PRO", "MAX"].flatMap((plan) => [`USAGE_${plan}_WEEKLY_MICROS`, `USAGE_${plan}_SESSION_MICROS`, `PLAN_${plan}_PRICE_MICROS`]),
      ...Object.keys(process.env).filter((name) => name.startsWith("PRICE_")),
      ...Object.keys(process.env).filter((name) => /^OPENROUTER_[A-Z_]*MODEL$/.test(name) || /^COMPUTER_[A-Z_]+$/.test(name) || name === "PAGE_MODEL" || name === "PAGE_APPS_ENABLED" || name === "PAGES_ENABLED")];
    return [...[...new Set(names)].flatMap(name => process.env[name] ? [{ name, value: process.env[name]!, isSecret: true }] : []), { name: "COOPER_BACKGROUND_ENABLED", value: "true", isSecret: false }];
  }, { override: true })] },
});
