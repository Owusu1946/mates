import { type WorkflowCard } from "./integrations.js";
import type { ChatTurn } from "./chat.js";
import { type PersonaMate } from "./mates.js";
import { type Plan } from "./plans.js";
import type { UsageSource } from "./db/schema.js";
import { type AttachmentRef } from "./attachments.js";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};
export type ModelMessage = {
  role: string;
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  attachments?: AttachmentRef[];
  full?: boolean;
};
export type PendingPlan = {
  pendingPlan: Plan;
  hash: string;
  expiresAt: string;
  cardId: string;
  apps: [string, { name: string; logo?: string }][];
};
export type PendingApproval = {
  pendingActionCall: ToolCall;
  expiresAt: string;
  keys?: string[];
  canAlways?: boolean;
  card?: WorkflowCard;
};
export type AgentExecution = {
  runId: string;
  chatId?: string;
  timezone?: string;
  preamble?: string;
  speaker?: PersonaMate;
  otherSpeakers?: string[];
  boardTask?: boolean;
  usageSource?: UsageSource;
  live?: boolean;
  resumeCheckpoint?: boolean;
  onModelStart?(): void;
  onFirstToken?(): void;
  onToolStep?(): void;
  checkpoint(
    pending: Record<string, unknown> | null,
    history?: Record<string, unknown>[],
  ): Promise<void>;
};
export type AgentRequest = {
  turns: ChatTurn[];
  signal: AbortSignal;
  userId: string;
  resumeRunId?: string;
  choice?: string;
  execution?: AgentExecution;
};
