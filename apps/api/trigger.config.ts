import "./src/load-env.js";
import { defineConfig } from "@trigger.dev/sdk";
import { syncEnvVars } from "@trigger.dev/build/extensions/core";

export default defineConfig({
  // Cloud indexing imports this file without local .env or reserved TRIGGER_* variables.
  project: process.env.TRIGGER_PROJECT_REF ?? "proj_eoagsiurjiyczepdfzff",
  runtime: "node",
  dirs: ["./src/trigger"],
  maxDuration: 720,
  retries: { enabledInDev: false, default: { maxAttempts: 1 } },
  // Best-effort warm processes reduce handoff/routine cold starts; Trigger may still stop them.
  processKeepAlive: true,
  build: { extensions: [syncEnvVars(() => {
    const names = ["DATABASE_URL", "DIRECT_DATABASE_URL", "CLERK_SECRET_KEY", "OPENROUTER_API_KEY", "COMPOSIO_API_KEY", "BROWSERBASE_API_KEY", "BROWSERBASE_PROJECT_ID", "PARALLEL_API_KEY", "EXPO_ACCESS_TOKEN", "MODAL_TOKEN_ID", "MODAL_TOKEN_SECRET", "DAYTONA_API_KEY", "DAYTONA_TARGET", "DAYTONA_SNAPSHOT", "COMPUTER_PROVIDER", "E2B_API_KEY", "E2B_TEMPLATE", "E2B_TIMEOUT_MS", "OPENROUTER_PROVISIONING_KEY", "OPENROUTER_CODE_MODEL", "CODE_RUN_LIMIT_USD", "GITHUB_APP_ID", "GITHUB_APP_SLUG", "GITHUB_APP_PRIVATE_KEY", "GITHUB_APP_CLIENT_ID", "GITHUB_APP_CLIENT_SECRET", "SLACK_TOKEN_KEY", "API_PUBLIC_URL", "SITE_URL", "RECALL_API_KEY", "RECALL_REGION", "CALL_TOKEN_SECRET", "DECKS_ENABLED", "DECK_MODEL", "DECK_DAILY_LIMIT", "RIDES_ENABLED", "HABITS_ENABLED",
      // Texting (texting/): the worker sends the answers back.
      "LINQ_API_V3_API_KEY", "LINQ_WEBHOOK_SECRET", "TEXTING_NUMBER", "INWORLD_API_KEY",
      // This PC (pc/pc-call.ts): the worker reaches a user's PC through the API with this secret.
      "PC_LINK_SECRET",
      // Usage limits: the worker checks and meters too, so it must agree with the API.
      "USAGE_ENFORCE", "DEFAULT_PLAN",
      ...["STARTER", "PLUS", "PRO", "MAX"].flatMap((plan) => [`USAGE_${plan}_WEEKLY_MICROS`, `USAGE_${plan}_SESSION_MICROS`, `PLAN_${plan}_PRICE_MICROS`]),
      ...Object.keys(process.env).filter((name) => name.startsWith("PRICE_")),
      // Which models the worker uses (chat, fallback, vision, memory, review, the computer's) and the
      // computer's own settings: without them the worker falls back to defaults the API doesn't use.
      ...Object.keys(process.env).filter((name) => /^OPENROUTER_[A-Z_]*MODEL$/.test(name) || /^COMPUTER_[A-Z_]+$/.test(name) || name === "PAGE_MODEL" || name === "PAGE_APPS_ENABLED" || name === "PAGES_ENABLED")];
    // Reserved TRIGGER_* values are provided by Trigger, not synced from the laptop.
    return [...[...new Set(names)].flatMap(name => process.env[name] ? [{ name, value: process.env[name]!, isSecret: true }] : []), { name: "COOPER_BACKGROUND_ENABLED", value: "true", isSecret: false }];
  }, { override: true })] },
});
