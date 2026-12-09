import type { CodeItem, Engine, Mapped } from "@muse-clone/code-core";
import { describe, expect, it } from "vitest";
import { activityFor } from "@muse-clone/code-core";
import { CoderFailure, driveCoder, itemWriter, type Inbox } from "./code-session.js";

/** An engine whose events the test pushes, recording what the run asked of it. */
function fakeEngine() {
  const queue: Mapped[] = [];
  let wake: (() => void) | null = null;
  const calls: string[] = [];
  const push = (mapped: Mapped) => {
    queue.push(mapped);
    wake?.();
  };
  const engine: Engine = {
    capabilities: { steer: true, interrupt: true, permissionModes: ["full-access"] },
    ready: async () => undefined,
    openSession: async () => "ses_1",
    attachSession: () => undefined,
    subscribe: async (signal) =>
      (async function* () {
        while (!signal.aborted) {
          const next = queue.shift();
          if (next) yield next;
          else await new Promise<void>((resolve) => (wake = resolve));
        }
      })(),
    startTurn: async (text) => {
      calls.push(`turn: ${text}`);
      return 1;
    },
    steer: async (text) => void calls.push(`steer: ${text}`),
    interrupt: async () => void calls.push("interrupt"),
    respond: async () => undefined,
  };
  return { engine, push, calls };
}

const reply = (text: string): CodeItem => ({ id: "p1", turn: 1, type: "assistant_message", text, status: "completed", title: null, startedAt: null, completedAt: null });
const message = (text: string): Extract<CodeItem, { type: "user_message" }> => ({ id: `m-${text}`, turn: 1, type: "user_message", text, status: "pending", title: null, startedAt: null, completedAt: null });

function inbox(waiting: string[] = []) {
  const box = { waiting: waiting.map(message), dropped: false };
  const value: Inbox = {
    take: async () => box.waiting.splice(0),
    drop: async () => void (box.dropped = true),
  };
  return { box, value };
}

const sink = () => {
  const rows: CodeItem[] = [];
  return { rows, put: (item: CodeItem) => void rows.push(item), flush: async () => undefined };
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a coder turn", () => {
  it("ends when the coder goes idle, with what it said, and every row written", async () => {
    const { engine, push } = fakeEngine();
    const rows = sink();
    const coder = await driveCoder(engine, { log: { add: () => undefined }, inbox: inbox().value }, rows);
    const done = coder.turn("Add a thing.", 60_000);
    await tick();
    push({ items: [reply("Added it.")] });
    push({ items: [], settled: { status: "completed" } });
    await expect(done).resolves.toBe("Added it.");
    expect(rows.rows.map((row) => row.id)).toEqual(["p1"]);
    await coder.close();
  });

  it("fails with the coder's reason, never as the request's fault", async () => {
    const { engine, push } = fakeEngine();
    const coder = await driveCoder(engine, { log: { add: () => undefined }, inbox: inbox().value }, sink());
    const done = coder.turn("Add a thing.", 60_000);
    await tick();
    push({ items: [], settled: { status: "failed", error: "Insufficient credits" } });
    await expect(done).rejects.toThrow(new CoderFailure("Insufficient credits."));
    await coder.close();
  });

  it("gives up after the model keeps failing, and stops the coder", async () => {
    const { engine, push, calls } = fakeEngine();
    const coder = await driveCoder(engine, { log: { add: () => undefined }, inbox: inbox().value }, sink());
    const done = coder.turn("Add a thing.", 60_000);
    await tick();
    push({ items: [], retry: { attempt: 3, message: "Rate limited" } });
    await expect(done).rejects.toThrow(/keeps failing: Rate limited/);
    expect(calls).toContain("interrupt");
    await coder.close();
  });

  it("hands messages sent between turns to the next turn", async () => {
    const { engine, push, calls } = fakeEngine();
    const coder = await driveCoder(engine, { log: { add: () => undefined }, inbox: inbox(["use blue, not green"]).value }, sink());
    const done = coder.turn("Fix the test.", 60_000);
    await tick();
    push({ items: [], settled: { status: "completed" } });
    await done;
    expect(calls[0]).toBe("turn: Fix the test.\n\nThe user also said, while you were working:\n- use blue, not green");
    await coder.close();
  });

  it("says so on the row when a message never reached the coder", async () => {
    const { engine } = fakeEngine();
    const box = inbox();
    const coder = await driveCoder(engine, { log: { add: () => undefined }, inbox: box.value }, sink());
    await coder.close();
    expect(box.box.dropped).toBe(true);
  });
});

describe("the run's card", () => {
  it("shows a short line for what's happening now, not for what's done", () => {
    const base = { id: "t", turn: 1, title: null, startedAt: null, completedAt: null };
    expect(activityFor({ ...base, type: "command_execution", input: "pnpm test\n--watch=false", status: "running" })).toBe("Running pnpm test");
    expect(activityFor({ ...base, type: "file_change", fileName: "/work/repo/src/a.ts", status: "running" })).toBe("Editing src/a.ts");
    expect(activityFor({ ...base, type: "approval", kind: "command", patterns: [], status: "waiting" })).toBe("Waiting for your OK");
    expect(activityFor({ ...base, type: "dynamic_tool", toolName: "read", input: {}, title: "Read /work/repo/README.md", status: "running" })).toBe("Reading README.md");
    expect(activityFor({ ...base, type: "command_execution", input: "pnpm test", status: "completed" })).toBeNull();
  });
});

describe("writing rows", () => {
  it("writes the latest version of each row once, in the order they first appeared", async () => {
    const writes: { item: CodeItem; seq: number }[][] = [];
    const writer = itemWriter("run_1", new Date(Date.now() - 1_000), async (_runId, rows) => void writes.push(rows));
    writer.put(reply("On"));
    writer.put({ ...reply("On it."), id: "p1" });
    writer.put({ ...reply("Next"), id: "p2" });
    await writer.flush();
    expect(writes).toHaveLength(1);
    expect(writes[0]!.map((row) => row.item.type === "assistant_message" && row.item.text)).toEqual(["On it.", "Next"]);
    expect(writes[0]![0]!.seq).toBeLessThanOrEqual(writes[0]![1]!.seq);
  });
});
