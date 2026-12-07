import type { SentFile } from "../chat/attachments.logic.ts";
import type { ShapeName } from "@muse-clone/mascot";
import type { MateColor } from "../theme/matePalette.ts";

export type MateStatus = "idle" | "listening" | "thinking" | "working" | "happy" | "waiting";

export type Mate = {
  id: string;
  name: string;
  role: string;
  color: MateColor;
  shape: ShapeName;
  status: MateStatus;
  step?: string;
};

export type BriefRow = { label: string; text: string };

export type CardStatus = { pending: string } | { error: string };

type Resumable = { resumeRunId?: string };

export type CardMate = { id: string; name: string; gradient: [string, string, string]; shape?: string };
export type ScreenMark = { label: string; element?: string; box?: { image: "Front window.jpg" | "Whole screen.jpg" | "Selected area.jpg"; x: number; y: number; width: number; height: number } };
export type ScreenPoint = { marks: ScreenMark[]; steps: { text: string; marks: ScreenMark[] }[] };
export type ComputerFile = { name: string; size: number; id?: string; contentType?: string; skipped?: "too_big" | "type" | "limit" };
export type HandoffStatus = "queued" | "working" | "review" | "changes" | "done" | "waiting" | "failed";
export type DeckStatus = "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";

export type Card =
  | { type: "brief"; title: string; rows: BriefRow[] }
  | { type: "handoff"; from: CardMate; asked: boolean; round?: number; items: { mate: CardMate; task: string; status: HandoffStatus; step?: string }[] }
  | { type: "appPage"; pageId: string; title: string; height?: number;   status?: "writing" | "editing" | "failed"; draftId?: string; error?: string }
  | { type: "deck"; deckId: string; title: string; status: DeckStatus; built: number; total: number; slides: { id: string; title: string }[]; error?: string }
  | { type: "newMate"; mate: CardMate & { role: string; description: string; chatId: string } }
  | { type: "consult"; mate: CardMate; question: string; found: number }
  | { type: "computer"; goalId: string; goal: string; status: "queued" | "running" | "waiting" | "done" | "failed" | "cancelled"; waitingFor?: "approval" | "login" | "question" | "user_control"; question?: string; step?: string; summary?: string; error?: string; files?: ComputerFile[] }
  | { type: "screenMarks"; label: string; point: ScreenPoint }
  | { type: "activity"; label: string; steps: { label: string; done: boolean; app?: string }[]; startedAt?: string; finishedAt?: string; state: "running" | "done" | "stopped" | "error" }
  | ({ type: "approval"; title: string; detail: string; meta: string; allow: string; state: "open" | "allowed" | "skipped"; canAlways?: boolean; fields?: BriefRow[]; targets?: string[] } & Resumable)
  | ({ type: "choice"; title: string; detail?: string; options: { id: string; label: string; detail?: string; app?: string }[]; state: "open" | "done" } & Resumable)
  | { type: "summary"; icon: "monitor" | "globe" | "phone" | "file" | "users" | "brain" | "clock" | "info"; title: string; detail?: string; state: "running" | "done" | "waiting" | "error"; onPhone?: boolean }
  | { type: "run"; runId: string; title: string; project: string; files: number; pr?: number }
  | { type: "sources"; sources: Source[] }
  | { type: "memory"; id?: string; text: string; action: "saved" | "updated" | "forgotten"; undone?: boolean }
  | { type: "results"; app: CardApp; title: string; items: ResultItem[]; followUps?: { label: string; prompt: string }[] }
  | ({ type: "plan"; title: string; state: "review" | "running" | "done" | "declined"; actions: PlanAction[] } & Resumable)
  | { type: "comparison"; suggestion: string; perMate: { mateId: string; recommendation: string; basis: string }[]; disagreements: string[] }
  | { type: "schedule"; routineId?: string; version?: number; title: string; when: string; next: string; status: "active" | "paused" | "cancelled" }
  | { type: "watch"; watchId?: string; version?: number; title: string; condition: string; action: string; every: string | null; app: string | null; lastNote: string | null; lastChecked: string | null; status: "active" | "paused" | "fired" | "cancelled" | "expired" | "failed" }
  | ({ type: "connect"; app: CardApp; reason: string; state: "needed" | "connecting" | "connected" } & Resumable);

export type CardApp = { slug: string; name: string };
export type Source = { id: string; url: string; title: string; domain: string; published?: string; favicon?: string };
export type ResultItem = { id: string; from: string; title: string; snippet: string; time: string; unread?: boolean; url?: string };
export type PlanAction = { id: string; app: CardApp; label: string; detail?: string; selected: boolean; status?: "done" | "skipped" | "running" | "failed"; error?: string; undo?: { kind: "app" | "reminder"; id: string } };

export type MessageTag = { kind: "web" | "chief" | "mate" | "app"; id: string; label: string };

export type Quote = { id: string; author: string; text: string };

export type Message = {
  id: string;
  author: string;
  text: string;
  card?: Card;
  cards?: Card[];
  cardStatuses?: Record<number, CardStatus>;
  files?: SentFile[];
  replyTo?: Quote;
  pinned?: boolean;
  rating?: "up" | "down";
  versions?: string[];
  version?: number;
  failed?: boolean;
  failedReason?: string;
  edited?: boolean;
  tags?: MessageTag[];
  day?: string;
  sourceId?: string;
  live?: boolean;
  step?: string;
  versionIds?: string[];
};

export type Chat = {
  id: string;
  kind: "mate" | "group" | "thread";
  title: string;
  mateIds: string[];
  leadId: string;
  preview: string;
  time: string;
  unread?: boolean;
};

export type Repo = { id: string; name: string; where: "this PC" | "cloud" };

export const REPOS: Repo[] = [
  { id: "muse-clone", name: "muse-clone", where: "this PC" },
  { id: "finora", name: "finora", where: "cloud" },
];

export const LEAD_ID = "lead";

export type SampleProfile = { bio: string; memories: string[] };
