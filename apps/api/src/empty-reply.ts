/**
 * After using tools, a model's last step can come back with no words and no further tool calls,
 * which left the chat with a blank reply even though the reminder was set or the email read
 * (agent-chat.ts). The run asks once more, with tools off; if that's empty too, it says this.
 */

/** Asked once, with tools switched off, when a step after tools came back empty. */
export const EMPTY_AFTER_TOOLS_NUDGE =
  "Your last step returned no reply. Using the tool results above, tell the user in one or two short sentences what you did and anything they need to know. Don't call any tools.";

type Message = { role: string; content?: unknown };

const FAILED = /"(error|blocked|failed)"\s*:\s*(true|"[^"]+"|\{)|"success(ful)?"\s*:\s*false/i;

/** The words to show when even the retry is empty: honest about whether the tools worked. */
export function emptyReplyFallback(messages: readonly Message[]): string {
  const lastUser = messages.map((message) => message.role).lastIndexOf("user");
  const results = messages.slice(lastUser + 1).filter((message) => message.role === "tool");
  const failed = results.some((message) => typeof message.content === "string" && FAILED.test(message.content));
  return failed
    ? "Something went wrong while I was doing that, so it may not have finished. Try again, or tell me what to change."
    : "Done.";
}
