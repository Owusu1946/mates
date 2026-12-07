export type CallPhase = "lobby" | "connecting" | "live" | "ended";
export type MateStatus = "joining" | "joined";

export interface BotMate {
  id: string;
  name: string;
  role: string;
  gradient: [string, string, string];
  shape?: string;
  lines: string[];
}

export interface CallMember extends BotMate {
  status: MateStatus;
  speaking: boolean;
}

export interface Caption {
  id: string | number;
  speaker: string;
  text: string;
}

export type CallRoster = { lead: BotMate; others: BotMate[]; group: string[]; chatId?: string };

export type CallSummary = { duration: number; members: BotMate[]; dropped?: boolean; usageLimit?: boolean };

export interface CallSession {
  lead: BotMate;
  available: BotMate[];
  groupMembers: string[];
  preview: boolean;
  phase: CallPhase;
  invited: string[];
  members: CallMember[];
  muted: boolean;
  speakerOn: boolean;
  captionsOn: boolean;
  captions: Caption[];
  elapsed: number;
  summary: CallSummary | null;
  reconnecting: boolean;
  error: string | null;
  setInvited: (ids: string[]) => void;
  toggleInvite: (id: string) => void;
  start: () => void;
  cancel: () => void;
  end: () => void;
  reset: () => void;
  invite: (mate: BotMate) => void;
  remove: (id: string) => void;
  toggleMute: () => void;
  toggleSpeaker: () => void;
  toggleCaptions: () => void;
}

export const asMember = (mate: BotMate, status: MateStatus): CallMember => ({ ...mate, status, speaking: false });
