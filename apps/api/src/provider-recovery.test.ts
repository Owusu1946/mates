import { describe, expect, it, vi } from "vitest";
import { failedReadTools, providerOutcomes, providerProblem, savedRecovery, recoveryChoice, providerWriteKey, runProviderCall, providerRetryDelay } from "./provider-recovery.js";

describe("provider recovery", () => {
  it.each([
    [{ status: 401 }, "authentication"], [{ status: 403 }, "permission"],
    [{ status: 429 }, "rate_limit"], [{ status: 504 }, "timeout"],
    [{ status: 503 }, "unavailable"], [{ status: 422 }, "invalid_request"],
    [new Error("fetch failed"), "unavailable"], [new SyntaxError("bad JSON"), "malformed_response"],
  ])("classifies %o without exposing raw provider text", (error, expected) => {
    expect(providerProblem(error)).toBe(expected);
  });
  it("keeps empty lookups successful and ignores message content", () => {
    expect(providerOutcomes(["GMAIL_FETCH_EMAILS"], { data: { messages: [] } })[0]?.problem).toBeUndefined();
    expect(providerOutcomes(["GMAIL_FETCH_EMAILS"], { data: { messages: [{ error: "words in an email" }] } })[0]?.status).toBe("confirmed");
    expect(providerOutcomes(["GMAIL_FETCH_EMAILS"], { response_data: { successful: false } })[0]?.status).toBe("failed");
  });
  it("preserves successful siblings and retries only failed reads", () => {
    const tools = [{ tool_slug: "GMAIL_FETCH_EMAILS" }, { tool_slug: "GOOGLECALENDAR_LIST_EVENTS" }, { tool_slug: "GMAIL_SEND_EMAIL" }];
    const outcomes = providerOutcomes(tools.map(t => t.tool_slug), { successful: false, data: { results: [
      { tool_slug: tools[0]!.tool_slug, response: { successful: true, data: { messages: [{ id: "mail1" }] } } },
      { tool_slug: tools[1]!.tool_slug, response: { successful: false, error: { status: 429 } } },
      { tool_slug: tools[2]!.tool_slug, response: { successful: false, error: "timeout" } },
    ] } });
    expect(outcomes[0]?.problem).toBeUndefined();
    expect(outcomes[1]?.problem).toBe("rate_limit");
    expect(failedReadTools(tools, outcomes)).toEqual([tools[1]]);
  });
  it("does not turn missing or mismatched results into successful actions", () => {
    expect(providerOutcomes(["GMAIL_SEND_EMAIL", "GMAIL_FETCH_EMAILS"], { data: { results: [
      { tool_slug: "GMAIL_FETCH_EMAILS", successful: true },
    ] } }).every(o => o.problem === "malformed_response")).toBe(true);
    for (const result of [undefined, {}, null, { data: { id: "id" } }])
      expect(providerOutcomes(["GMAIL_SEND_EMAIL"], result)[0]).toMatchObject({ status: "uncertain", problem: "malformed_response" });
    expect(providerOutcomes(["GMAIL_SEND_EMAIL"], { successful: true, data: { response_data: { successful: false } } })[0]?.status).toBe("failed");
  });
});

describe("saved provider choices", () => {
  const call = { id: "c1", type: "function" as const, function: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: JSON.stringify({ tools: [
    { tool_slug: "GMAIL_SEND_EMAIL", arguments: { to: "friend@example.test", body: "Hello" } },
    { tool_slug: "GOOGLECALENDAR_LIST_EVENTS", arguments: { calendar_id: "work", time_min: "2026-12-05" } },
  ] }) } };
  const tools = JSON.parse(call.function.arguments).tools;
  it("keeps exact failed read arguments and excludes a successful send", () => {
    const pending = savedRecovery(call, [tools[1]], "timeout", 1, 1000);
    expect(JSON.parse(pending.call!.function.arguments).tools).toEqual([tools[1]]);
    expect(recoveryChoice(pending, `retry_provider:${pending.id}`, 1001)).toBe("retry");
    expect(recoveryChoice(pending, "retry_provider:older-card", 1001)).toBeUndefined();
    expect(recoveryChoice(pending, `retry_provider:${pending.id}`, 2_000_000)).toBeUndefined();
  });
  it("rejects writes even if a malformed stored checkpoint contains one", () => {
    const pending = savedRecovery(call, [tools[0]], "timeout", 1, 1000);
    expect(recoveryChoice(pending, `retry_provider:${pending.id}`, 1001)).toBeUndefined();
    expect(recoveryChoice(pending, `skip_provider:${pending.id}`, 1001)).toBe("skip");
  });
  it("bounds retries and rate-limit backoff while always allowing a partial answer", () => {
    const pending = savedRecovery(call, [tools[1]], "rate_limit", 1, 1000);
    expect(recoveryChoice(pending, `retry_provider:${pending.id}`, 1001)).toBeUndefined();
    expect(recoveryChoice(pending, `retry_provider:${pending.id}`, 31_001)).toBe("retry");
    expect(recoveryChoice(pending, `skip_provider:${pending.id}`, 1001)).toBe("skip");
    expect(savedRecovery(call, [tools[1]], "timeout", 3, 1000).call).toBeUndefined();
    expect(savedRecovery(call, [tools[1]], "invalid_request", 1, 1000).call).toBeUndefined();
  });
  it("treats reordered write arguments as the same action, without conflating different writes", () => {
    expect(providerWriteKey("GMAIL_SEND_EMAIL", { body: "Hello", to: "a" })).toBe(providerWriteKey("GMAIL_SEND_EMAIL", { to: "a", body: "Hello" }));
    expect(providerWriteKey("GMAIL_SEND_EMAIL", { body: "Hello" }, "account-a")).not.toBe(providerWriteKey("GMAIL_SEND_EMAIL", { body: "Hello" }, "account-b"));
    expect(providerWriteKey("GMAIL_SEND_EMAIL", { to: "b", body: "Hello" })).not.toBe(providerWriteKey("GMAIL_SEND_EMAIL", { to: "a", body: "Hello" }));
  });
  it("does not confirm an ambiguous write response", () => {
    expect(providerOutcomes(["GMAIL_SEND_EMAIL"], { data: {} })[0]?.problem).toBe("malformed_response");
    expect(providerOutcomes(["GMAIL_SEND_EMAIL"], { successful: true, data: { id: "sent" } })[0]?.problem).toBeUndefined();
  });
});

describe("provider attempts with local mocks", () => {
  const read = { tool_slug: "GOOGLECALENDAR_LIST_EVENTS", arguments: { calendar_id: "work", time_min: "2026-12-05T09:00:00Z", time_max: "2026-12-05T17:00:00Z" } };
  const send = { tool_slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "ama@example.test", body: "Sent once" } };
  const call = { id: "batch", type: "function" as const, function: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: JSON.stringify({ tools: [send, read] }) } };
  it("keeps the sent receipt and retries only the calendar read, with the same time range", async () => {
    const execute = vi.fn().mockResolvedValueOnce(JSON.stringify({ successful: false, data: { results: [
      { tool_slug: send.tool_slug, response: { successful: true, data: { id: "sent1" } } },
      { tool_slug: read.tool_slug, response: { successful: false, error: { status: 504 } } },
    ] } })).mockResolvedValueOnce(JSON.stringify({ successful: true, data: { results: [
      { tool_slug: read.tool_slug, response: { successful: true, data: { events: [{ id: "event1" }] } } },
    ] } }));
    const first = await runProviderCall(call, execute);
    expect(first.failed).toBe(true);
    expect(first.outcomes[0]?.problem).toBeUndefined();
    const pending = savedRecovery(call, failedReadTools([send, read], first.outcomes), first.problem, 1);
    expect(recoveryChoice(pending, `retry_provider:${pending.id}`)).toBe("retry");
    const second = await runProviderCall(pending.call!, execute);
    expect(second.failed).toBe(false);
    expect(JSON.parse(execute.mock.calls[1]![0].function.arguments).tools).toEqual([read]);
    expect(execute).toHaveBeenCalledTimes(2);
  });
  it.each([new Error("network offline"), new SyntaxError("malformed JSON")])("does not silently repeat an uncertain send: %o", async error => {
    const execute = vi.fn().mockRejectedValue(error);
    const result = await runProviderCall(call, execute);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(result.outcomes.every(o => o.problem)).toBe(true);
    const pending = savedRecovery(call, failedReadTools([send, read], result.outcomes), result.problem, 1);
    expect(JSON.parse(pending.call!.function.arguments).tools).toEqual([read]);
  });
  it("honours provider backoff and never treats permission errors as empty results", async () => {
    const execute = vi.fn().mockRejectedValue({ status: 429, headers: { "retry-after": "120" } });
    const result = await runProviderCall(call, execute);
    expect(result.retryDelayMs).toBe(120_000);
    expect(providerRetryDelay({ headers: { "retry-after": "Thu, 01 Jan 1970 00:02:00 GMT" } }, 0)).toBe(120_000);
    execute.mockRejectedValue({ status: 403 });
    const forbidden = await runProviderCall(call, execute);
    expect(forbidden.outcomes.every(o => o.problem === "permission")).toBe(true);
  });
});

it("never uses a nested attendee ID or a wrapper ID for Undo", () => {
  const ids = (value: unknown) => {
    const [outcome] = providerOutcomes(["GOOGLECALENDAR_CREATE_EVENT"], value);
    return outcome?.status === "confirmed" ? outcome.resourceIds : {};
  };
  expect(ids({ successful: true, id: "wrapper" })).toEqual({});
  expect(ids({ successful: true, data: { attendees: [{ id: "person" }] } })).toEqual({});
  expect(ids({ successful: true, data: { id: "event", attendees: [{ id: "person" }] } })).toEqual({ id: "event" });
});
