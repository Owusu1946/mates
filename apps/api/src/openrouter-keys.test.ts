import { afterEach, describe, expect, it, vi } from "vitest";
import { createRunKey } from "./openrouter-keys.js";

describe("run keys", () => {
  afterEach(() => vi.unstubAllGlobals());

  const sent = async (uncapped: boolean) => {
    vi.stubEnv("OPENROUTER_PROVISIONING_KEY", "prov");
    const fetch = vi.fn(async () => new Response(JSON.stringify({ key: "sk-or-run", data: { hash: "h1" } })));
    vi.stubGlobal("fetch", fetch);
    await createRunKey("run_1", 3, uncapped);
    return JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
  };

  it("caps each run's key by default", async () => {
    expect(await sent(false)).toEqual({ name: "mates-run-run_1", limit: 3 });
  });

  it("leaves the cap off only when switched off before launch", async () => {
    expect(await sent(true)).toEqual({ name: "mates-run-run_1" });
  });
});
