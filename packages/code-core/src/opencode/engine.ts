import { createOpencodeClient, type OpencodeClient } from "@opencode-ai/sdk/v2/client";
import type { Engine } from "../engine.js";
import { OpencodeItemMapper } from "./events.js";
import { permissionReply, permissionRules } from "./permissions.js";

export type OpencodeServer = {
  /** Where `opencode serve` listens. */
  baseUrl: string;
  /** The server's password (`OPENCODE_SERVER_PASSWORD`). A server we start always has one. */
  password: string;
  /** The workspace the coder works in. */
  directory: string;
  /** Other names for it, such as its real path behind a mount, which the coder may report instead. */
  aliases?: readonly string[];
};

/** Basic auth as opencode expects it: the user is always "opencode" (T3 Code's `createOpenCodeSdkClient`). */
export const opencodeAuth = (password: string) => `Basic ${Buffer.from(`opencode:${password}`, "utf8").toString("base64")}`;

/** Starts `opencode serve` on a port of your choosing (T3 Code's `startServerAttempt`). */
export const opencodeServeArgs = (port: number, hostname = "127.0.0.1") => ["serve", `--hostname=${hostname}`, `--port=${port}`];

// opencode orders messages by id: 48 bits of time and a counter, then random characters
// (T3 Code's `makeOpenCodeMessageId`).
let clock = { ms: 0, counter: 0 };
export function messageId(now = Date.now()) {
  clock = clock.ms === now ? { ms: now, counter: clock.counter + 1 } : { ms: now, counter: 1 };
  const time = BigInt.asUintN(48, BigInt(now) * 0x1000n + BigInt(clock.counter)).toString(16).padStart(12, "0");
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const random = Array.from({ length: 28 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  return `msg_${time}${random}`;
}

/** opencode in server mode, on one model (`providerID/modelID`, e.g. "openrouter/…"). */
export function opencodeEngine(server: OpencodeServer, model: { providerID: string; modelID: string }): Engine {
  const client: OpencodeClient = createOpencodeClient({
    baseUrl: server.baseUrl,
    directory: server.directory,
    headers: { Authorization: opencodeAuth(server.password) },
    throwOnError: true,
  });
  let sessionId: string | null = null;
  let mapper: OpencodeItemMapper | null = null;
  // Steers opencode hasn't taken in yet: an idle before it does is not the end of the turn.
  const unseenSteers = new Set<string>();

  const session = () => {
    if (!sessionId) throw new Error("No coding session is open.");
    return sessionId;
  };
  const attach = (id: string) => {
    sessionId = id;
    mapper = new OpencodeItemMapper(id, [server.directory, ...(server.aliases ?? [])]);
  };
  const prompt = async (text: string, id = messageId()) => {
    await client.session.promptAsync({ sessionID: session(), messageID: id, model, parts: [{ type: "text", text }] });
    return id;
  };

  return {
    capabilities: { steer: true, interrupt: true, permissionModes: ["supervised", "auto-accept-edits", "full-access"] },
    async ready(timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const healthy = await client.global.health({ signal: AbortSignal.timeout(5_000) }).then((response) => response.data?.healthy === true, () => false);
        if (healthy) return;
        if (Date.now() > deadline) throw new Error("The coder didn’t start in time.");
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    },
    async openSession({ title, permissionMode }) {
      const created = await client.session.create({ title, permission: permissionRules(permissionMode) });
      attach(created.data!.id);
      return sessionId!;
    },
    attachSession: attach,
    async subscribe(signal) {
      const subscription = await client.event.subscribe(undefined, { signal });
      return (async function* () {
        for await (const event of subscription.stream) {
          if (signal.aborted || !mapper) return;
          if (event.type === "message.updated" && unseenSteers.delete(event.properties.info.id)) continue;
          const mapped = mapper.map(event);
          if (mapped.settled?.status === "completed" && unseenSteers.size) delete mapped.settled;
          if (mapped.items.length || mapped.settled || mapped.retry) yield mapped;
        }
      })();
    },
    async startTurn(text) {
      const turn = mapper!.beginTurn();
      await prompt(text);
      return turn;
    },
    async steer(text) {
      const id = messageId();
      unseenSteers.add(id);
      try {
        await prompt(text, id);
      } catch (error) {
        unseenSteers.delete(id);
        throw error;
      }
    },
    async interrupt() {
      await client.session.abort({ sessionID: session() });
    },
    async respond(requestId, decision) {
      await client.permission.reply({ requestID: requestId, reply: permissionReply(decision) });
    },
  };
}
