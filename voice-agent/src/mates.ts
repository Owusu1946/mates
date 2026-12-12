import { beta, llm, voice } from '@livekit/agents';
import { z } from 'zod';
import type { CallApi, CallContext, CallMate, TranscriptLine } from './api.ts';
import { goToSlide, isSlideCue, presentDeck, type Presenting, stopPresentingTool } from './presenting.ts';
import { addressedReply, greeting, mateInstructions, meetingInstructions } from './prompts.ts';
import { ttsFor } from './voices.ts';


export type CallState = {
  api: CallApi;
  context: Pick<CallContext, 'memories' | 'recent' | 'chatTitle' | 'brief'>;
  userName?: string;
  roster: Map<string, CallMate>;
  present: string[];
  leadId: string;
  agents: Map<string, MateAgent>;
  previous?: MateAgent;
  publish: (attributes: Record<string, string>) => void;
  publishEnding?: () => Promise<void>;
  meeting?: boolean;
  lastSpokeAt?: number;
  transcript?: { readonly lines: readonly TranscriptLine[]; add?(speaker: string, text: string): void };
  pendingTurn?: string;
  presenting?: Presenting;
  waitingFor?: { deckId: string; timer: ReturnType<typeof setInterval> };
};

const TASK_CONTEXT_LINES = 150;

export const FOLLOW_UP_MS = 25_000;

export function addressed(text: string, name: string) {
  const words = [name, ...name.split(/\s+/), 'mates'].filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`\\b(${words.join('|')})\\b`, 'i').test(text);
}

const LEAD_IN = String.raw`(?:(?:hey|hi|hello|ok|okay|so|and|now|right|alright|yo)[\s,]+)*`;
const escapeName = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function addressedMate(text: string, mates: CallMate[]): CallMate | undefined {
  const clean = text.trim();
  return mates.find((mate) => {
    const names = [...new Set([mate.name, mate.name.split(/\s+/)[0]!])].filter((n) => n.length > 1).map(escapeName).join('|');
    return new RegExp(String.raw`^${LEAD_IN}(?:${names})\b`, 'i').test(clean) || new RegExp(String.raw`[,!]\s*(?:${names})[\s?.!]*$`, 'i').test(clean);
  });
}

export const presentAttributes = (state: CallState) => ({ 'mates.present': JSON.stringify(state.present) });

export class MateAgent extends voice.Agent<CallState> {
  readonly mate: CallMate;

  constructor(mate: CallMate, state: CallState) {
    super({
      instructions: instructionsFor(mate, state),
      tts: ttsFor(mate.voice),
      tools: [
        ...(state.meeting ? [] : [passTo]),
        startTask,
        ...(state.meeting ? [presentDeck, goToSlide, stopPresentingTool] : []),
        beta.createEndCallTool({
          deleteRoom: false,
          ignoreOnEnter: true,
          onToolCompleted: async () => { await state.publishEnding?.(); },
        }),
      ],
    });
    this.mate = mate;
  }

  override async onUserTurnCompleted(_chatCtx: llm.ChatContext, newMessage: llm.ChatMessage): Promise<void> {
    const state = this.session.userData;
    if (!state.meeting) {
      const others = state.present.filter((id) => id !== this.mate.id).map((id) => state.roster.get(id)).filter((m): m is CallMate => !!m);
      const target = addressedMate(newMessage.textContent ?? '', others);
      if (!target) return;
      state.previous = this;
      state.pendingTurn = newMessage.textContent ?? '';
      state.transcript?.add?.('You', state.pendingTurn);
      setTimeout(() => this.session.updateAgent(agentFor(state, target.id)), 0);
      throw new voice.StopResponse();
    }
    const followUp = state.lastSpokeAt !== undefined && Date.now() - state.lastSpokeAt < FOLLOW_UP_MS;
    const text = newMessage.textContent ?? '';
    const cue = !!state.presenting && isSlideCue(text);
    if (!followUp && !cue && !addressed(text, this.mate.name)) throw new voice.StopResponse();
  }

  override async onEnter(): Promise<void> {
    const state = this.session.userData;
    state.publish({ 'mates.speaker': this.mate.id, ...presentAttributes(state) });
    if (state.meeting) return;
    const handedOver = state.previous && state.previous !== this;
    if (handedOver) {
      const chatCtx = this.chatCtx.copy();
      const known = new Set(chatCtx.items.map((item) => item.id));
      const carried = state.previous!.chatCtx.copy({ excludeInstructions: true }).truncate(12);
      chatCtx.items.push(...carried.items.filter((item) => !known.has(item.id)));
      const spokenTo = state.pendingTurn;
      state.pendingTurn = undefined;
      if (spokenTo) chatCtx.addMessage({ role: 'user', content: spokenTo });
      await this.updateChatCtx(chatCtx);
      if (spokenTo) {
        this.session.generateReply({ instructions: addressedReply(this.mate) });
        return;
      }
    }
    this.session.generateReply({ instructions: greeting(this.mate, !handedOver, state.userName), toolChoice: 'none' });
  }
}

export function instructionsFor(mate: CallMate, state: CallState) {
  if (state.meeting) return meetingInstructions(mate, state.context, state.userName);
  const others = state.present.filter((id) => id !== mate.id).map((id) => state.roster.get(id)!).filter(Boolean);
  return mateInstructions(mate, others, state.context, state.userName);
}

export function agentFor(state: CallState, mateId: string) {
  let agent = state.agents.get(mateId);
  if (!agent) {
    agent = new MateAgent(state.roster.get(mateId)!, state);
    state.agents.set(mateId, agent);
  }
  return agent;
}

export async function refreshInstructions(state: CallState) {
  await Promise.all([...state.agents.values()].map((agent) => agent.updateInstructions(instructionsFor(agent.mate, state))));
}

export const MAX_PRESENT = 4;

export type RosterChange = { ok: true; present: string[] } | { ok: false; error: string };

export async function inviteMate(session: voice.AgentSession<CallState>, mateId: string): Promise<RosterChange> {
  const state = session.userData;
  if (state.present.includes(mateId)) return { ok: true, present: state.present };
  if (state.present.length >= MAX_PRESENT) return { ok: false, error: `A call holds ${MAX_PRESENT} mates at most.` };
  const roster = await state.api.invite(mateId);
  for (const mate of roster) state.roster.set(mate.id, mate);
  const joined = state.roster.get(mateId);
  if (!joined) return { ok: false, error: "That mate couldn't join." };
  state.present = [...state.present, mateId];
  await refreshInstructions(state);
  state.publish(presentAttributes(state));
  session.generateReply({ instructions: `${joined.name} (${joined.brief}) just joined the call. Welcome them in one short sentence; don't speak for them.`, toolChoice: 'none' });
  return { ok: true, present: state.present };
}

export async function removeMate(session: voice.AgentSession<CallState>, mateId: string): Promise<RosterChange> {
  const state = session.userData;
  if (mateId === state.leadId) return { ok: false, error: 'The mate you called stays on the call.' };
  if (!state.present.includes(mateId)) return { ok: true, present: state.present };
  state.present = state.present.filter((id) => id !== mateId);
  await refreshInstructions(state);
  state.publish(presentAttributes(state));
  const current = session.currentAgent as MateAgent;
  if (current.mate.id === mateId) {
    state.previous = current;
    session.updateAgent(agentFor(state, state.leadId));
  }
  return { ok: true, present: state.present };
}

const nameKey = (name: string) => name.trim().toLowerCase();

export const passTo = llm.tool({
  name: 'pass_to',
  description:
    "Hand the conversation to another mate on this call, when the user asks for them by name or the question is clearly theirs. They speak next, in their own voice. Only mates on the call can take it.",
  parameters: z.object({ mate: z.string().describe("The other mate's name, exactly as listed on the call") }),
  execute: async ({ mate }, { ctx }: llm.ToolOptions<CallState>) => {
    const state = ctx.userData;
    const current = ctx.session.currentAgent as MateAgent;
    const id = state.present.find((presentId) => nameKey(state.roster.get(presentId)?.name ?? '') === nameKey(mate));
    if (!id) return `${mate} isn't on this call. On the call: ${state.present.map((p) => state.roster.get(p)?.name).join(', ')}.`;
    if (id === current.mate.id) return `You are ${mate}; answer yourself.`;
    state.previous = current;
    return llm.handoff({ agent: agentFor(state, id), returns: `Passed to ${mate}.` });
  },
});

export const startTask = llm.tool({
  name: 'start_task',
  description:
    'Start work that needs apps, the web, research, writing, email or code. It runs in the background in your chat with the user, and the result appears there; it is not done when this returns.',
  parameters: z.object({ task: z.string().describe('The whole task in plain words, with every detail the user gave') }),
  execute: async ({ task }, { ctx }: llm.ToolOptions<CallState>) => {
    const current = ctx.session.currentAgent as MateAgent;
    try {
      const state = ctx.userData;
      await state.api.startTask(current.mate.id, task, state.meeting ? state.transcript?.lines.slice(-TASK_CONTEXT_LINES) : undefined);
      return 'Started. It is running in the chat now; the result will appear there.';
    } catch {
      return 'Not started: Mates could not be reached just now. Nothing was done.';
    }
  },
});
