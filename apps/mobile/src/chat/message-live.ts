export type LiveMessage = {
  status?: { type?: string; reason?: string };
  metadata?: { custom?: unknown };
};

export const isMessageLive = (s: { message: LiveMessage }) =>
  s.message.status?.type === "running" || (s.message.metadata?.custom as { live?: unknown } | undefined)?.live === true;
