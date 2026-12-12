import { createHmac, randomUUID } from "node:crypto";
import { activityFor, opencodeEngine, opencodeServeArgs, requestItem, type CodeItem, type Engine, type PermissionMode, type Settled } from "@muse-clone/code-core";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { CODER_PORT, type Computer } from "./computer.js";
import { getDb } from "./db/client.js";
import { codeRunItems, codeRuns } from "./db/schema.js";
import { CODE_MODEL } from "./models.js";
import { syncRunActivitySoon } from "./code-activity.js";

/**
 * The coder, live: `opencode serve` in the run's sandbox, driven through the engine boundary in
 * @muse-clone/code-core (T3 Code's provider adapter, ported). What it does lands as timeline rows
 * in `code_run_items`; a message or an approval from the app reaches it through its tunnel.
 */

/** Failed model calls in a row before the run gives up and says why. */
const MODEL_RETRIES = 3;
/** Silence after which the coder is presumed stuck. */
const QUIET_MS = 15 * 60_000;
/** Rows are written at most this often, so a fast coder isn't a database write per token. */
const WRITE_EVERY_MS = 500;

/** A failure whose message is safe to show the user as-is: the reason, as a sentence. */
export class CoderFailure extends Error {
  constructor(reason: string) {
    const text = reason.trim();
    super(/[.!?…]$/.test(text) ? text : `${text}.`);
  }
}

/**
 * The coder's server password, from the run id and a server secret. Never stored: the worker and
 * the API work it out the same way, and it means nothing once the sandbox is gone.
 */
export function enginePassword(runId: string) {
  const secret = process.env.CODE_ENGINE_SECRET ?? process.env.CLERK_SECRET_KEY ?? "";
  if (!secret) throw new Error("CODE_ENGINE_SECRET isn’t set.");
  return createHmac("sha256", secret).update(`code-engine:${runId}`).digest("base64url");
}

const engineFor = (url: string, runId: string, directory: string, aliases: string[] = []) => opencodeEngine({ baseUrl: url, password: enginePassword(runId), directory, aliases }, { providerID: "openrouter", modelID: CODE_MODEL });

/**
 * A row's place in the timeline: milliseconds since the run was created, when it first appeared.
 * The worker and the API (your messages) both write rows, so the order comes from the clock.
 */
export const seqAt = (createdAt: Date, at = Date.now()) => Math.max(0, at - createdAt.getTime());

/** Writes rows as they change, coalesced: the latest version of each row, every WRITE_EVERY_MS. */
export function itemWriter(runId: string, createdAt: Date, write = writeItems) {
  const seqs = new Map<string, number>();
  let dirty = new Map<string, CodeItem>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = async () => {
    timer = null;
    if (!dirty.size) return;
    const batch = [...dirty.values()];
    dirty = new Map();
    await write(runId, batch.map((item) => ({ item, seq: seqs.get(item.id)! }))).catch((error) => console.error("code_items_write_failed", { runId, error: error instanceof Error ? error.message : String(error) }));
  };
  return {
    put(item: CodeItem) {
      if (!seqs.has(item.id)) seqs.set(item.id, seqAt(createdAt));
      dirty.set(item.id, item);
      timer ??= setTimeout(() => void flush(), WRITE_EVERY_MS);
    },
    async flush() {
      if (timer) clearTimeout(timer);
      await flush();
    },
  };
}

export async function writeItems(runId: string, rows: { item: CodeItem; seq: number }[]) {
  await getDb()
    .insert(codeRunItems)
    .values(rows.map(({ item, seq }) => ({ runId, itemId: item.id, seq, turn: item.turn, type: item.type, status: item.status, item })))
    .onConflictDoUpdate({
      target: [codeRunItems.runId, codeRunItems.itemId],
      set: { status: sql`excluded.status`, item: sql`excluded.item`, updatedAt: sql`now()` },
    });
  // The step under way, or a question for you, is what a build's Live Activity says next.
  syncRunActivitySoon(runId);
}

/**
 * What you asked for, first in the run's timeline the moment the run is made, so the run view
 * is never blank while the computer starts. The coder writes the same row later; it keeps its place.
 */
export async function writeRequest(run: Pick<typeof codeRuns.$inferSelect, "id" | "task" | "createdAt">) {
  await writeItems(run.id, [{ item: requestItem(run.task, run.createdAt), seq: 0 }]);
}

export type Coder = {
  /** One turn: resolves with what the coder said, or throws a `CoderFailure`. */
  turn(prompt: string, timeoutMs: number): Promise<string>;
  close(): Promise<void>;
};

type UserMessage = Extract<CodeItem, { type: "user_message" }>;

/** Messages you sent while the run works, waiting for the coder (`user_message` rows, pending). */
export type Inbox = {
  /** Takes what's waiting, marking it taken. */
  take(): Promise<UserMessage[]>;
  /** Marks messages the coder never got (the run ended first). */
  drop(): Promise<void>;
};

export type CoderInput = {
  run: { id: string; createdAt: Date; task: string; permissionMode: PermissionMode };
  /** The run's capped OpenRouter key; it lives only in the coder's process environment. */
  key: string;
  log: { add(text: string): void };
  /** Called once the coder is reachable, with where. */
  onLive(url: string, sessionId: string): Promise<unknown>;
};

type DriveInput = { log: CoderInput["log"]; inbox: Inbox };

/** How often a turn checks for messages you sent. */
const INBOX_EVERY_MS = 3_000;

/** Starts the coder in the sandbox and opens its session. */
export async function startCoder(computer: Computer, input: CoderInput): Promise<Coder> {
  const { run } = input;
  const items = itemWriter(run.id, run.createdAt);
  // The timeline opens with what you asked for.
  items.put({ id: "task", turn: 1, type: "user_message", text: run.task, status: "completed", title: null, startedAt: run.createdAt.toISOString(), completedAt: run.createdAt.toISOString() });
  const password = enginePassword(run.id);
  const config = JSON.stringify({ $schema: "https://opencode.ai/config.json", autoupdate: false, share: "disabled" });
  // Backgrounded with its output in a file: the run reads the coder through its API, not its logs.
  const started = await computer.run(`opencode ${opencodeServeArgs(CODER_PORT, "0.0.0.0").join(" ")} > /work/opencode.log 2>&1 & echo $!`, {
    env: { OPENROUTER_API_KEY: input.key, OPENCODE_SERVER_PASSWORD: password, OPENCODE_CONFIG_CONTENT: config },
    secrets: [input.key, password],
  });
  if (started.code !== 0) throw new CoderFailure("The coder couldn’t start.");
  const url = await computer.tunnel(CODER_PORT);
  // A project's folder is a mounted volume: the coder may report files by the real path behind it.
  const real = (await computer.run(`realpath ${JSON.stringify(computer.workdir)}`).catch(() => null))?.output.trim();
  const engine = engineFor(url, run.id, computer.workdir, real && real !== computer.workdir && real.startsWith("/") ? [real] : []);
  await engine.ready(60_000).catch(async () => {
    const log = (await computer.readFile("/work/opencode.log"))?.trim().split("\n").at(-1)?.slice(0, 200);
    throw new CoderFailure(`The coder couldn’t start${log ? `: ${log}` : ""}`);
  });
  // The run's own mode: full access unless you chose to be asked (runs a mate starts keep full
  // access, since the sandbox is the boundary and nobody may be there to answer).
  const sessionId = await engine.openSession({ title: run.task.slice(0, 80), permissionMode: run.permissionMode });
  await input.onLive(url, sessionId);
  return driveCoder(engine, { log: input.log, inbox: dbInbox(run.id) }, items);
}

/**
 * Runs turns on a ready engine, writing what happens as rows. Messages you send mid-turn are
 * steered in (the engine says it can); between turns they ride along with the next prompt.
 * Exported for tests.
 */
export async function driveCoder(engine: Engine, input: DriveInput, items: Pick<ReturnType<typeof itemWriter>, "put" | "flush">, now = () => Date.now()): Promise<Coder> {
  const stop = new AbortController();
  const events = await engine.subscribe(stop.signal);
  let heard = now();
  let said = new Map<string, string>();
  let waiting: ((settled: Settled) => void) | null = null;
  const settle = (settled: Settled) => {
    const resolve = waiting;
    waiting = null;
    resolve?.(settled);
  };

  void (async () => {
    try {
      for await (const mapped of events) {
        heard = now();
        for (const item of mapped.items) {
          items.put(item);
          const line = activityFor(item);
          if (line) input.log.add(line);
          if (item.type === "assistant_message") said.set(item.id, item.text);
        }
        if (mapped.retry && mapped.retry.attempt >= MODEL_RETRIES) {
          await engine.interrupt().catch(() => undefined);
          settle({ status: "failed", error: `The coding model (${CODE_MODEL}) keeps failing${mapped.retry.message ? `: ${mapped.retry.message}` : ""}.` });
        }
        if (mapped.settled) settle(mapped.settled);
      }
    } catch (error) {
      if (!stop.signal.aborted) settle({ status: "failed", error: "Lost touch with the coder." });
    }
  })();

  const steerWaiting = async () => {
    if (!engine.capabilities.steer) return;
    for (const message of await input.inbox.take().catch(() => [])) {
      // Taken but not delivered: say so on the row rather than lose it quietly.
      await engine.steer(message.text).catch(() => items.put({ ...message, status: "failed" }));
    }
  };

  return {
    async turn(prompt, timeoutMs) {
      said = new Map();
      heard = now();
      const settled = new Promise<Settled>((resolve) => (waiting = resolve));
      const queued = await input.inbox.take().catch(() => []);
      await engine.startTurn(queued.length ? `${prompt}\n\nThe user also said, while you were working:\n${queued.map((message) => `- ${message.text}`).join("\n")}` : prompt);
      const deadline = now() + timeoutMs;
      const watchdog = setInterval(() => {
        if (now() - heard > QUIET_MS) void engine.interrupt().catch(() => undefined).then(() => settle({ status: "failed", error: "The coder stopped responding for 15 minutes." }));
        else if (now() > deadline) void engine.interrupt().catch(() => undefined).then(() => settle({ status: "failed", error: "The coder ran out of time." }));
      }, 5_000);
      const inbox = setInterval(() => void steerWaiting(), INBOX_EVERY_MS);
      try {
        const result = await settled;
        await items.flush();
        if (result.status === "failed") throw new CoderFailure(result.error ?? "The coder stopped.");
        if (result.status === "interrupted") throw new CoderFailure("The coder was stopped.");
        return [...said.values()].join("\n");
      } finally {
        clearInterval(watchdog);
        clearInterval(inbox);
      }
    },
    async close() {
      stop.abort();
      settle({ status: "interrupted" });
      await items.flush();
      await input.inbox.drop().catch(() => undefined);
    },
  };
}

// ── The app's side: reading rows, and reaching the coder while a run is live ───────────────

/** Rows changed since `after` (all of them without it), in timeline order. */
export async function codeRunItemsSince(runId: string, after?: Date) {
  const rows = await getDb()
    .select({ item: codeRunItems.item, updatedAt: codeRunItems.updatedAt })
    .from(codeRunItems)
    .where(after ? and(eq(codeRunItems.runId, runId), gt(codeRunItems.updatedAt, after)) : eq(codeRunItems.runId, runId))
    .orderBy(asc(codeRunItems.seq));
  const cursor = rows.reduce<Date | null>((latest, row) => (!latest || row.updatedAt > latest ? row.updatedAt : latest), null);
  return { items: rows.map((row) => row.item), cursor };
}

/** The inbox of messages you sent a run, kept as `user_message` rows. */
export function dbInbox(runId: string): Inbox {
  const settle = (status: "completed" | "failed") =>
    getDb()
      .update(codeRunItems)
      .set({ status, item: sql`jsonb_set(${codeRunItems.item}, '{status}', to_jsonb(${status}::text))`, updatedAt: new Date() })
      .where(and(eq(codeRunItems.runId, runId), eq(codeRunItems.type, "user_message"), eq(codeRunItems.status, "pending")))
      .returning({ item: codeRunItems.item });
  return {
    take: async () => (await settle("completed")).map(({ item }) => item).filter((item): item is UserMessage => item.type === "user_message"),
    drop: async () => void (await settle("failed")),
  };
}

/** Adds a message from you to a live run; the worker hands it to the coder at its next safe point. */
export async function sendCodeMessage(run: Pick<typeof codeRuns.$inferSelect, "id" | "createdAt">, text: string) {
  const [latest] = await getDb().select({ turn: sql<number>`coalesce(max(${codeRunItems.turn}), 1)` }).from(codeRunItems).where(eq(codeRunItems.runId, run.id));
  const item: CodeItem = { id: `msg-${randomUUID()}`, turn: latest?.turn ?? 1, type: "user_message", text, status: "pending", title: null, startedAt: new Date().toISOString(), completedAt: null };
  await getDb().insert(codeRunItems).values({ runId: run.id, itemId: item.id, seq: seqAt(run.createdAt), turn: item.turn, type: item.type, status: item.status, item });
  return item;
}

/** The live coder of a run, or null when it isn't running any more. */
export function liveEngine(run: Pick<typeof codeRuns.$inferSelect, "id" | "engineUrl" | "engineSession">, workdir: string) {
  if (!run.engineUrl || !run.engineSession) return null;
  const engine = engineFor(run.engineUrl, run.id, workdir);
  engine.attachSession(run.engineSession);
  return engine;
}

/** What the live view gets each time something changes. */
export type CodeRunUpdate = { items: CodeItem[]; status: (typeof codeRuns.$inferSelect)["status"] };

const STREAM_EVERY_MS = 1_000;
const ACTIVE_STATUSES = new Set(["queued", "cloning", "coding", "checking", "pushing"]);

/**
 * A run's timeline as server-sent events: everything so far, then only rows that changed. Ends a
 * moment after the run does. Polls the rows the worker writes, so it works from any API instance.
 */
export function codeRunStream(run: typeof codeRuns.$inferSelect, load: () => Promise<typeof codeRuns.$inferSelect | null>, signal: AbortSignal) {
  const encoder = new TextEncoder();
  const send = (update: CodeRunUpdate) => encoder.encode(`event: items\ndata: ${JSON.stringify(update)}\n\n`);
  let closed = false;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let cursor: Date | undefined;
      let current = run;
      let first = true;
      let quietSince = Date.now();
      try {
        while (!closed && !signal.aborted) {
          const { items, cursor: latest } = await codeRunItemsSince(run.id, cursor);
          if (items.length || first) controller.enqueue(send({ items, status: current.status }));
          if (latest) cursor = latest;
          // A last look after the run ends, for rows written as it settled.
          if (!ACTIVE_STATUSES.has(current.status) && !items.length && !first) break;
          first = false;
          if (Date.now() - quietSince >= 15_000) {
            controller.enqueue(encoder.encode(": keep-alive\n\n"));
            quietSince = Date.now();
          }
          await new Promise((resolve) => setTimeout(resolve, STREAM_EVERY_MS));
          const next = await load();
          if (!next) break;
          if (next.status !== current.status) controller.enqueue(send({ items: [], status: next.status }));
          current = next;
        }
      } catch (error) {
        if (!closed && !signal.aborted) controller.error(error);
        return;
      }
      if (!closed) controller.close();
    },
    cancel() {
      closed = true;
    },
  });
}
