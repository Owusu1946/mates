import { type JobContext, ServerOptions, cli, defineAgent, inference, llm, log, voice } from '@livekit/agents';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createCallApi, dispatchSchema } from './api.ts';
import { type CallState, type MateAgent, agentFor, inviteMate, removeMate } from './mates.ts';
import { stopWaiting } from './presenting.ts';
import { Transcript } from './transcript.ts';

dotenv.config({ path: '.env.local' });

export const AGENT_NAME = process.env.LIVEKIT_AGENT_NAME ?? 'mates-voice';
const MAX_CALL_MS = 30 * 60_000;
const MAX_MEETING_MS = 2 * 60 * 60_000;
const WRAP_UP_MS = 20_000;

const rosterPayload = z.object({ mateId: z.string().uuid() });
const parseJson = (text: string | undefined): unknown => {
  try {
    return JSON.parse(text || 'null');
  } catch {
    return null;
  }
};

export default defineAgent({
  entry: async (ctx: JobContext) => {
    const logger = log();
    const dispatch = dispatchSchema.safeParse(parseJson(ctx.job.metadata));
    const baseUrl = process.env.MATES_API_URL;
    if (!dispatch.success || !baseUrl) {
      logger.error({ dispatch: dispatch.success, baseUrl: !!baseUrl }, 'call_dispatch_invalid');
      ctx.shutdown('invalid dispatch');
      return;
    }
    const api = createCallApi({ baseUrl, dispatch: dispatch.data });

    const [context] = await Promise.all([api.context(), ctx.connect()]).catch(async (error: unknown) => {
      logger.error({ error: String(error), callId: dispatch.data.callId }, 'call_context_failed');
      await ctx.deleteRoom().catch(() => {});
      ctx.shutdown('no call context');
      return [null];
    });
    if (!context) return;

    const meeting = dispatch.data.mode === 'meeting';
    const roster = new Map(context.mates.map((mate) => [mate.id, mate]));
    const leadId = context.leadMateId && roster.has(context.leadMateId) ? context.leadMateId : context.mates[0]!.id;
    const state: CallState = {
      api,
      context,
      userName: dispatch.data.userName,
      roster,
      present: [leadId, ...context.mates.map((m) => m.id).filter((id) => id !== leadId)],
      leadId,
      agents: new Map(),
      publish: (attributes) => void ctx.room.localParticipant?.setAttributes(attributes).catch(() => {}),
      publishEnding: async () => {
        await ctx.room.localParticipant?.setAttributes({ "mates.ending": "true" });
      },
      meeting,
    };

    const session = new voice.AgentSession<CallState>({
      stt: new inference.STT({ model: 'deepgram/nova-3', language: 'en' }),
      keytermsOptions: { keyterms: context.keyterms },
      llm: new inference.LLM({ model: 'openai/gpt-5.6-luna', modelOptions: { reasoning_effort: 'low' } }),
      turnHandling: { turnDetection: new inference.TurnDetector(), preemptiveGeneration: { enabled: true } },
      userAwayTimeout: meeting ? MAX_MEETING_MS / 1000 : 20,
      expressive: { speechSteering: { nonverbalSounds: { crying: false, vocalizing: false, reflexSounds: false } } },
      userData: state,
    });

    const transcript = new Transcript();
    state.transcript = transcript;
    session.on(voice.AgentSessionEventTypes.ConversationItemAdded, (event) => {
      if (!(event.item instanceof llm.ChatMessage) || !event.item.textContent) return;
      if (event.item.role === 'user') transcript.add(meeting ? 'Meeting' : 'You', event.item.textContent);
      else if (event.item.role === 'assistant') {
        state.lastSpokeAt = Date.now();
        transcript.add((session.currentAgent as MateAgent).mate.name, event.item.textContent);
      }
    });

    ctx.addShutdownCallback(async () => {
      stopWaiting(state);
      if (state.presenting) await api.stopPresenting().catch(() => undefined);
      await api.end(transcript.report()).catch((error: unknown) => logger.error({ error: String(error) }, 'call_end_report_failed'));
    });

    let checkedIn = false;
    session.on(voice.AgentSessionEventTypes.UserStateChanged, (event) => {
      if (event.newState === 'speaking') checkedIn = false;
      if (event.newState !== 'away' || meeting) return;
      if (!checkedIn) {
        checkedIn = true;
        session.generateReply({ instructions: 'The user has gone quiet. Briefly ask if they are still there.', toolChoice: 'none' });
      } else {
        void session.say("I'll let you go for now. Talk soon!").waitForPlayout().finally(() => session.shutdown());
      }
    });

    const usualMs = meeting ? MAX_MEETING_MS : MAX_CALL_MS;
    const outOfUsage = dispatch.data.maxMs !== undefined && dispatch.data.maxMs < usualMs;
    const cap = setTimeout(() => {
      if (outOfUsage) state.publish({ 'mates.endReason': 'usage_limit' });
      session.generateReply({
        instructions: outOfUsage
          ? meeting
            ? "The user's plan has reached its usage limit, so you need to drop off this meeting. Say so in one short sentence and that the notes are on their way."
            : "The user has reached their plan's usage limit, so the call has to end now. Say so kindly in one sentence, that it resets soon and they can see the details in Settings, then say goodbye."
          : meeting
            ? "You've been in this meeting for two hours and need to drop off. Say so in one short sentence and that the notes are on their way."
            : "The call has reached its thirty minute limit. Say you need to wrap up, and that they can call back or carry on in the chat. Say goodbye.",
        toolChoice: 'none',
      });
      setTimeout(() => void (outOfUsage ? (state.publishEnding?.() ?? Promise.resolve()).catch(() => {}) : Promise.resolve()).finally(() => session.shutdown()), WRAP_UP_MS).unref();
    }, outOfUsage ? dispatch.data.maxMs : usualMs);
    cap.unref();

    session.on(voice.AgentSessionEventTypes.Close, (event) => {
      clearTimeout(cap);
      ctx.shutdown(String(event.reason));
    });

    const rosterHandler = (change: typeof inviteMate) => async (data: { payload: string }) => {
      const input = rosterPayload.safeParse(parseJson(data.payload));
      if (!input.success) return JSON.stringify({ ok: false, error: 'Choose a mate.' });
      const result = await change(session, input.data.mateId).catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : "That didn't work." }));
      return JSON.stringify(result);
    };
    ctx.room.localParticipant?.registerRpcMethod('mates.invite', rosterHandler(inviteMate));
    ctx.room.localParticipant?.registerRpcMethod('mates.remove', rosterHandler(removeMate));

    await session.start({ agent: agentFor(state, leadId), room: ctx.room });
  },
});

cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: AGENT_NAME }));
