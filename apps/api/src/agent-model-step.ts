import { chatSettings } from "./model-settings.js";
import { conversationCache } from "./prompt-cache.js";
import { activityLabel } from "./action-policy.js";
import { citeLinks } from "./web-search.js";
import { seeingModel } from "./vision.js";
import { AnswerStream } from "./answer-stream.js";
import { stripSpeakerPrefix } from "./groups.js";
import { PAGE_APP_TOOLS } from "./page-apps.js";
import { metered, meterOpenRouter, type OpenRouterUsage } from "./usage/openrouter.js";
import { expandAttachments } from "./attachments.js";
import type { ToolCall } from "./agent-types.js";
import type { AgentRuntime } from "./agent-runtime.js";
import type { AgentOutput } from "./agent-output.js";

export async function requestAgentModel(
  run: AgentRuntime,
  output: AgentOutput,
  batch: { turn: number },
) {
  let text = "";
  const provider = await expandAttachments(run.messages, run.userId, run.attachmentCache);

  const stepModel = await seeingModel(run.state.model, provider);
  const settings = await chatSettings(stepModel, run.trivialMessage);
  if (!run.state.modelStartObserved) {
    run.state.modelStartObserved = true;
    run.execution?.onModelStart?.();
  }
  const modelStartedAt = performance.now();
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    signal: run.signal,
    headers: {
      authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(
      metered({
        model: stepModel,
        ...settings,
        stream: true,
        ...conversationCache(stepModel, provider, run.userId, run.execution?.chatId ?? run.runId),

        tools:
          run.state.emptyAfterTools > 0 ||
          run.state.stopProviderTools ||
          run.state.rideNeedsClarification ||
          run.state.outOfUsage ||
          batch.turn === 31
            ? []
            : run.state.finishWithResults
              ? run.tools.filter(
                  (tool) => "function" in tool && PAGE_APP_TOOLS.has(tool.function.name),
                )
              : run.tools,
        ...(run.forced.forced && run.webOn && batch.turn === 0 && !run.resumeRunId
          ? { tool_choice: { type: "function", function: { name: "web_search" } } }
          : {}),
        parallel_tool_calls: false,
      }),
    ),
  });
  if (!response.ok || !response.body) {
    const reason = await response.text().catch(() => "");
    throw new Error(
      `The model is unavailable (${stepModel}, HTTP ${response.status}): ${reason.slice(0, 500)}`,
    );
  }
  let stepUsage: OpenRouterUsage | undefined;
  const stepResponse: { model?: string; provider?: string } = {};
  let stepFirstTokenAt: number | undefined;
  let stepCompleted = false;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const calls = new Map<number, ToolCall>();

  let opening = true;
  const answer = new AnswerStream(
    (chunk) => output.send({ choices: [{ delta: { content: chunk } }] }),
    (chunk) => {
      const own =
        opening && run.execution?.otherSpeakers?.length
          ? stripSpeakerPrefix(chunk, run.execution.otherSpeakers)
          : chunk;
      opening = false;
      return run.ledger.size ? citeLinks(own, run.ledger) : own;
    },
  );
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let boundary = buffer.search(/\r?\n\r?\n/);
      while (boundary >= 0) {
        const event = buffer.slice(0, boundary);
        const separator = buffer.slice(boundary).match(/^\r?\n\r?\n/)![0];
        buffer = buffer.slice(boundary + separator.length);
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        if (data && data !== "[DONE]") {
          const chunk = JSON.parse(data) as {
            model?: string;
            provider?: string;
            error?: unknown;
            usage?: OpenRouterUsage;
            choices?: {
              delta?: {
                content?: string;
                tool_calls?: {
                  index: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }[];
              };
            }[];
          };
          if (chunk.usage) stepUsage = chunk.usage;
          if (chunk.model) stepResponse.model = chunk.model;
          if (chunk.provider) stepResponse.provider = chunk.provider;
          if (chunk.error)
            throw new Error(
              `The model could not finish this request (${stepModel}): ${JSON.stringify(chunk.error).slice(0, 500)}`,
            );
          const delta = chunk.choices?.[0]?.delta;
          if (stepFirstTokenAt === undefined && (delta?.content || delta?.tool_calls?.length))
            stepFirstTokenAt = performance.now();
          if (!run.state.firstTokenObserved && (delta?.content || delta?.tool_calls?.length)) {
            run.state.firstTokenObserved = true;
            run.execution?.onFirstToken?.();
          }
          if (delta?.content) text += delta.content;
          for (const fragment of delta?.tool_calls ?? []) {
            const call = calls.get(fragment.index) ?? {
              id: "",
              type: "function",
              function: { name: "", arguments: "" },
            };
            if (fragment.id) call.id = fragment.id;
            if (fragment.function?.name) call.function.name += fragment.function.name;
            if (fragment.function?.name && call.function.name === "COMPOSIO_SEARCH_TOOLS")
              output.activity(activityLabel("COMPOSIO_SEARCH_TOOLS"));
            if (fragment.function?.arguments)
              call.function.arguments += fragment.function.arguments;
            calls.set(fragment.index, call);
            if (fragment.function?.arguments) output.draftPage(call);
          }
          if (delta?.content) answer.push(delta.content, calls.size > 0);
        }
        boundary = buffer.search(/\r?\n\r?\n/);
      }
      if (done) break;
    }
    stepCompleted = true;
  } finally {
    reader.releaseLock();

    void meterOpenRouter(
      {
        userId: run.userId,
        source: run.execution?.usageSource ?? "chat",
        ref: run.execution?.runId ?? run.runId,
      },
      stepModel,
      stepUsage,
      {
        startedAt: modelStartedAt,
        firstTokenAt: stepFirstTokenAt,
        response: stepResponse,
        outcome: stepCompleted ? "completed" : "interrupted",
      },
    );
  }

  return { text, calls, answer };
}
