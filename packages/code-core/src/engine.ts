import type { ApprovalDecision, PermissionMode } from "./items.js";
import type { Mapped } from "./opencode/events.js";

/**
 * The boundary every coding engine sits behind, shaped after T3 Code's `ProviderAdapterV2`
 * (packages/provider-core/src/server/ProviderAdapter.ts) and cut to what a run uses. The run reads
 * `capabilities`, never the engine's name, and an engine declares only what it really supports
 * (T3 Code's docs/internals/03_providers.md).
 */
export type EngineCapabilities = {
  /** A message sent mid-turn reaches the coder at its next safe point. */
  steer: boolean;
  interrupt: boolean;
  /** Modes the engine enforces itself. Anything else runs as supervised. */
  permissionModes: readonly PermissionMode[];
};

export type Engine = {
  readonly capabilities: EngineCapabilities;
  /** Resolves once the engine answers, or throws after `timeoutMs`. */
  ready(timeoutMs: number): Promise<void>;
  /** Opens the conversation; returns its id. */
  openSession(input: { title: string; permissionMode: PermissionMode }): Promise<string>;
  /** Attaches to a conversation opened earlier, such as from another process. */
  attachSession(sessionId: string): void;
  /**
   * What the coder does, as timeline rows, until `signal` aborts. Resolves once listening, so a
   * turn started after it misses nothing.
   */
  subscribe(signal: AbortSignal): Promise<AsyncIterable<Mapped>>;
  /** Starts a turn; resolves once it's sent, returning the turn number. */
  startTurn(text: string): Promise<number>;
  steer(text: string): Promise<void>;
  interrupt(): Promise<void>;
  respond(requestId: string, decision: ApprovalDecision): Promise<void>;
};
