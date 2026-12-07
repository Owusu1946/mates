import type { ChatTurn } from "./chat.js";
import type { AgentExecution } from "./agent-types.js";
import { prepareAgentRun } from "./agent-setup.js";
import { createAgentRuntime } from "./agent-runtime.js";
import { createAgentStream } from "./agent-run.js";

export async function createAgentResponse(
  turns: ChatTurn[],
  signal: AbortSignal,
  userId: string,
  resumeRunId?: string,
  choice?: string,
  execution?: AgentExecution,
) {
  const prepared = await prepareAgentRun({ turns, signal, userId, resumeRunId, choice, execution });
  if (prepared instanceof Response) return prepared;
  return createAgentStream(createAgentRuntime(prepared));
}
