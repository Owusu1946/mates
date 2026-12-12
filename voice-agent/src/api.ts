import { z } from 'zod';


export const dispatchSchema = z.object({
  callId: z.string().uuid(),
  callToken: z.string().min(10),
  userName: z.string().optional(),
  timezone: z.string().optional(),
  mode: z.enum(['call', 'meeting']).optional(),
  maxMs: z.number().int().positive().optional(),
});
export type Dispatch = z.infer<typeof dispatchSchema>;

const mateSchema = z.object({
  id: z.string(),
  name: z.string(),
  brief: z.string(),
  voice: z.string(),
  color: z.string(),
  shape: z.string(),
});
export type CallMate = z.infer<typeof mateSchema>;

export const contextSchema = z.object({
  callId: z.string(),
  leadMateId: z.string().nullable(),
  chatKind: z.string(),
  chatTitle: z.string(),
  mates: z.array(mateSchema).min(1),
  memories: z.array(z.string()),
  recent: z.array(z.object({ role: z.string(), content: z.string() })),
  keyterms: z.array(z.string()),
  brief: z.string().nullish(),
});
export type CallContext = z.infer<typeof contextSchema>;

export type TranscriptLine = { speaker: string; text: string; at: string };

const deckSummarySchema = z.object({ id: z.string(), title: z.string(), status: z.string(), built: z.number(), total: z.number(), building: z.boolean(), fromThisChat: z.boolean() });
export type DeckSummary = z.infer<typeof deckSummarySchema>;

const presentSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('building'), deck: z.object({ id: z.string(), title: z.string(), built: z.number(), total: z.number() }) }),
  z.object({
    status: z.literal('presenting'),
    mode: z.enum(['screenshare', 'tile']),
    deck: z.object({ id: z.string(), title: z.string(), total: z.number() }),
    slide: z.object({ index: z.number(), title: z.string(), notes: z.string(), layout: z.string() }),
  }),
]);
export type PresentResult = z.infer<typeof presentSchema>;

export interface CallApi {
  context(): Promise<CallContext>;
  startTask(mateId: string, task: string, context?: readonly TranscriptLine[]): Promise<string>;
  findDecks(query?: string): Promise<DeckSummary[]>;
  present(deckId: string, slide: number): Promise<PresentResult>;
  stopPresenting(): Promise<void>;
  invite(mateId: string): Promise<CallMate[]>;
  end(report: { durationSec: number; transcript: TranscriptLine[] }): Promise<void>;
}

export class CallApiError extends Error {}

export function createCallApi(options: { baseUrl: string; dispatch: Dispatch; fetch?: typeof fetch }): CallApi {
  const send = options.fetch ?? fetch;
  const base = `${options.baseUrl.replace(/\/$/, '')}/v1/calls/${options.dispatch.callId}/agent`;
  const request = async (path: string, init: RequestInit & { timeoutMs?: number } = {}) => {
    const response = await send(`${base}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', 'x-call-token': options.dispatch.callToken },
      signal: AbortSignal.timeout(init.timeoutMs ?? 8_000),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new CallApiError(body?.error?.message ?? `The Mates API returned ${response.status}`);
    }
    return response.json() as Promise<unknown>;
  };
  return {
    async context() {
      return contextSchema.parse(await request('/context'));
    },
    async startTask(mateId, task, context) {
      const body = z.object({ runId: z.string() }).parse(await request('/tasks', { method: 'POST', body: JSON.stringify({ mateId, task, ...(context?.length ? { context } : {}) }) }));
      return body.runId;
    },
    async findDecks(query) {
      const body = z.object({ decks: z.array(deckSummarySchema) }).parse(await request(`/decks${query ? `?q=${encodeURIComponent(query)}` : ''}`));
      return body.decks;
    },
    async present(deckId, slide) {
      return presentSchema.parse(await request('/present', { method: 'POST', body: JSON.stringify({ deckId, slide }), timeoutMs: 20_000 }));
    },
    async stopPresenting() {
      await request('/present/stop', { method: 'POST', body: '{}', timeoutMs: 15_000 });
    },
    async invite(mateId) {
      const body = z.object({ mates: z.array(mateSchema) }).parse(await request('/mates', { method: 'POST', body: JSON.stringify({ mateId }) }));
      return body.mates;
    },
    async end(report) {
      await request('/end', { method: 'POST', body: JSON.stringify(report), timeoutMs: 7_000 });
    },
  };
}
