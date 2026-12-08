import { cacheRouting } from "./prompt-cache.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({
  agent: vi.fn(), expand: vi.fn(), memory: vi.fn(), recall: vi.fn(), embed: vi.fn(), meter: vi.fn(), seeing: vi.fn(),
}));
vi.mock("./agent-chat.js", () => ({ createAgentResponse: deps.agent }));
vi.mock("./attachments.js", async () => ({ attachmentRefSchema: (await import("zod")).z.object({ id: (await import("zod")).z.string() }), expandAttachments: deps.expand }));
vi.mock("./memory.js", () => ({ memoryContext: deps.memory }));
vi.mock("./recall.js", () => ({ recallContext: deps.recall }));
vi.mock("./embeddings.js", () => ({ embedOne: deps.embed }));
vi.mock("./usage/openrouter.js", () => ({ meterStream: deps.meter }));
vi.mock("./vision.js", () => ({ seeingModel: deps.seeing }));
import { PLAIN_CHAT_MODEL } from "./models.js";
import { requestChatCompletion } from "./chat.js";
import { plainChatInstructions } from "./chat-instructions.js";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("OPENROUTER_TASK_SETTINGS", undefined);
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  vi.stubEnv("COMPOSIO_API_KEY", "");
  deps.embed.mockResolvedValue([1]);
  deps.expand.mockImplementation(async (turns) => turns);
  deps.memory.mockResolvedValue(null);
  deps.seeing.mockImplementation(async (model) => model);
  deps.meter.mockImplementation((response) => response);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("plain chat request construction", () => {
  it("uses and meters the vision-selected model for expanded attachments", async () => {
    const expanded = [{ role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,test" } }] }];
    deps.expand.mockResolvedValue(expanded);
    deps.seeing.mockResolvedValue("test/vision");
    const fetcher = vi.fn<typeof fetch>(async () => new Response("answer"));
    vi.stubGlobal("fetch", fetcher);
    await requestChatCompletion([{ role: "user", content: "Describe this" }], new AbortController().signal, "user");
    expect(deps.seeing).toHaveBeenCalledWith(PLAIN_CHAT_MODEL, expanded);
    expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string).model).toBe("test/vision");
    expect(deps.meter).toHaveBeenCalledWith(expect.any(Response), expect.any(Object), "test/vision", expect.any(Number));
  });
  it("preserves persona, attachment context, memory, and recalled history in the fallback request", async () => {
    deps.expand.mockResolvedValue([{ role: "user", content: "[attached invoice text]" }]);
    deps.memory.mockResolvedValue({ enabled: true, settings: { historyRecall: true }, context: "Known user preferences" });
    deps.recall.mockResolvedValue("Earlier relevant exchange");
    const fetcher = vi.fn<typeof fetch>(async () => new Response("answer"));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const response = await requestChatCompletion([{ role: "user", content: "Read this invoice" }], signal, "user", undefined, undefined, "You are Esi, the user's finance mate.");
    const request = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(request.messages).toEqual([
      { role: "system", content: plainChatInstructions("You are Esi, the user's finance mate.", true) },
      { role: "system", content: "Known user preferences" },
      { role: "system", content: "Earlier relevant exchange" },
      { role: "user", content: "[attached invoice text]" },
    ]);
    expect(request.model).toBe(PLAIN_CHAT_MODEL);
    expect(request.prompt_cache_key).toBe(cacheRouting("user").prompt_cache_key);
    expect(request.prompt_cache_options).toBeUndefined();
    expect(request.tools).toBeUndefined();
    expect(request.stream).toBe(true);
    expect(fetcher.mock.calls[0][1]!.signal).toBe(signal);
    expect(await response.text()).toBe("answer");
    expect(deps.meter).toHaveBeenCalledWith(expect.any(Response), { userId: "user", source: "chat" }, expect.any(String), expect.any(Number));
  });

  it("uses plain chat after connection setup fails, without retrying the agent", async () => {
    vi.stubEnv("COMPOSIO_API_KEY", "test-composio");
    deps.agent.mockRejectedValue(new Error("connection failed"));
    const fetcher = vi.fn<typeof fetch>(async () => new Response("answer"));
    vi.stubGlobal("fetch", fetcher);
    await requestChatCompletion([{ role: "user", content: "Check my email" }], new AbortController().signal, "user");
    expect(deps.agent).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const request = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(request.messages[0].content).toContain("App integrations are unavailable");
  });

  it("enables provider-managed Claude caching for the actual vision-selected model", async () => {
    deps.seeing.mockResolvedValue("anthropic/claude-sonnet-5.5");
    const fetcher = vi.fn<typeof fetch>(async () => new Response("answer"));
    vi.stubGlobal("fetch", fetcher);
    await requestChatCompletion([{ role: "user", content: "Describe this" }], new AbortController().signal, "user");
    const request = JSON.parse(fetcher.mock.calls[0][1]!.body as string);
    expect(request).toMatchObject({ model: "anthropic/claude-sonnet-5.5", cache_control: { type: "ephemeral" } });
    expect(typeof request.messages[0].content).toBe("string");
    expect(request.prompt_cache_options).toBeUndefined();
  });

  it("validates plain-chat overrides against the actual vision-selected model", async () => {
    deps.seeing.mockResolvedValue("test/vision");
    vi.stubEnv("OPENROUTER_TASK_SETTINGS", JSON.stringify({ plain_chat: { "test/vision": { max_tokens: 800 } } }));
    const fetcher = vi.fn(async (url: string, _init?: RequestInit) => url.endsWith("/models")
      ? Response.json({ data: [{ id: "test/vision", supported_parameters: ["max_tokens"], top_provider: { max_completion_tokens: 2000 } }] })
      : new Response("answer"));
    vi.stubGlobal("fetch", fetcher);
    await requestChatCompletion([{ role: "user", content: "Describe this" }], new AbortController().signal, "user");
    const request = JSON.parse(fetcher.mock.calls[1][1]!.body as string);
    expect(request).toMatchObject({ model: "test/vision", max_tokens: 800, provider: { require_parameters: true } });
    expect(request.reasoning).toBeUndefined();
    expect(request.prompt_cache_options).toBeUndefined();
  });

  it("returns the agent response without appending plain chat instructions", async () => {
    vi.stubEnv("COMPOSIO_API_KEY", "test-composio");
    const agentResponse = new Response("agent answer");
    deps.agent.mockResolvedValue(agentResponse);
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await requestChatCompletion([{ role: "user", content: "Check my email" }], new AbortController().signal, "user")).toBe(agentResponse);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not answer a failed resumed action with a fresh plain chat completion", async () => {
    vi.stubEnv("COMPOSIO_API_KEY", "test-composio");
    deps.agent.mockRejectedValue(new Error("resume failed"));
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const response = await requestChatCompletion([{ role: "user", content: "ok" }], new AbortController().signal, "user", "run");
    expect(response.status).toBe(503);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
