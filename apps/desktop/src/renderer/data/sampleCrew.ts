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
  /** What it's doing right now, shown on hover while it works. */
  step?: string;
};

export type BriefRow = { label: string; text: string };

/** How an answer to a card stands on this device: on its way, or it couldn't go (chat/cards/cardAnswers.logic.ts). */
export type CardStatus = { pending: string } | { error: string };

/** A card that can be answered: the run waiting for the answer (resumed with it, apps/api durable-runs). */
type Resumable = { resumeRunId?: string };

/** A mate as a card names it, in its own look: it may not be in your crew list yet (a mate just made, a friend's). */
export type CardMate = { id: string; name: string; gradient: [string, string, string]; shape?: string };
/** A mate pointing at your screen (cooper_point_screen): rings by control id, or by a box (0 to 1000) in one of the pictures it saw. */
export type ScreenMark = { label: string; element?: string; box?: { image: "Front window.jpg" | "Whole screen.jpg" | "Selected area.jpg"; x: number; y: number; width: number; height: number } };
export type ScreenPoint = { marks: ScreenMark[]; steps: { text: string; marks: ScreenMark[] }[] };
/** A file a mate made on its computer: an attachment to download, or named with why it stayed there. */
export type ComputerFile = { name: string; size: number; id?: string; contentType?: string; skipped?: "too_big" | "type" | "limit" };
export type HandoffStatus = "queued" | "working" | "review" | "changes" | "done" | "waiting" | "failed";
export type DeckStatus = "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";

export type Card =
  | { type: "brief"; title: string; rows: BriefRow[] }
  /** What a reply is doing, and did: its steps (searching the web, reading pages), and how long it took. */
  | { type: "handoff"; from: CardMate; asked: boolean; round?: number; items: { mate: CardMate; task: string; status: HandoffStatus; step?: string }[] }
  | { type: "appPage"; pageId: string; title: string; height?: number; /** Being written (drawn from its draft), being updated, or it couldn't be made. */ status?: "writing" | "editing" | "failed"; draftId?: string; error?: string }
  | { type: "deck"; deckId: string; title: string; status: DeckStatus; built: number; total: number; slides: { id: string; title: string }[]; error?: string }
  | { type: "newMate"; mate: CardMate & { role: string; description: string; chatId: string } }
  | { type: "consult"; mate: CardMate; question: string; found: number }
  /** A task on your computer, as it was when the reply was written; the card follows it live while it's on. */
  | { type: "computer"; goalId: string; goal: string; status: "queued" | "running" | "waiting" | "done" | "failed" | "cancelled"; waitingFor?: "approval" | "login" | "question" | "user_control"; question?: string; step?: string; summary?: string; error?: string; files?: ComputerFile[] }
  /** Rings a mate drew over your screen from the summon bar; the chat just says so. */
  | { type: "screenMarks"; label: string; point: ScreenPoint }
  | { type: "activity"; label: string; steps: { label: string; done: boolean; app?: string }[]; startedAt?: string; finishedAt?: string; state: "running" | "done" | "stopped" | "error" }
  /** `always`: the API offers Always allow (never for money); `fields`/`targets`: what it will send, and to whom. */
  | ({ type: "approval"; title: string; detail: string; meta: string; allow: string; state: "open" | "allowed" | "skipped"; canAlways?: boolean; fields?: BriefRow[]; targets?: string[] } & Resumable)
  /** Pick one: which account, which app. */
  | ({ type: "choice"; title: string; detail?: string; options: { id: string; label: string; detail?: string; app?: string }[]; state: "open" | "done" } & Resumable)
  /** Everything else a mate shows (a deck, a computer task, a call): what it is and how it stands. */
  | { type: "summary"; icon: "monitor" | "globe" | "phone" | "file" | "users" | "brain" | "clock" | "info"; title: string; detail?: string; state: "running" | "done" | "waiting" | "error"; onPhone?: boolean }
  /** Code a mate did for you, as a job like any other: what changed, and a way in to see the work. */
  | { type: "run"; runId: string; title: string; project: string; files: number; pr?: number }
  // The rest follow the API's WorkflowCard (apps/api/src/integrations.ts), trimmed to what they show.
  /** The pages an answer drew on. */
  | { type: "sources"; sources: Source[] }
  /** A memory a mate saved, changed or forgot mid-chat. */
  | { type: "memory"; id?: string; text: string; action: "saved" | "updated" | "forgotten"; undone?: boolean }
  /** What a mate found in an app, like the emails that need you. */
  | { type: "results"; app: CardApp; title: string; items: ResultItem[]; followUps?: { label: string; prompt: string }[] }
  /** What a mate is about to do, for one OK, or has done. */
  | ({ type: "plan"; title: string; state: "review" | "running" | "done" | "declined"; actions: PlanAction[] } & Resumable)
  /** The lead's call after several mates answered the same question. */
  | { type: "comparison"; suggestion: string; perMate: { mateId: string; recommendation: string; basis: string }[]; disagreements: string[] }
  /** A routine set up in chat. */
  | { type: "schedule"; routineId?: string; version?: number; title: string; when: string; next: string; status: "active" | "paused" | "cancelled" }
  /** "Watch for X, then do Y". */
  | { type: "watch"; watchId?: string; version?: number; title: string; condition: string; action: string; every: string | null; app: string | null; lastNote: string | null; lastChecked: string | null; status: "active" | "paused" | "fired" | "cancelled" | "expired" | "failed" }
  /** An app a mate needs before it can carry on. */
  | ({ type: "connect"; app: CardApp; reason: string; state: "needed" | "connecting" | "connected" } & Resumable);

export type CardApp = { slug: string; name: string };
export type Source = { id: string; url: string; title: string; domain: string; published?: string; favicon?: string };
export type ResultItem = { id: string; from: string; title: string; snippet: string; time: string; unread?: boolean; url?: string };
export type PlanAction = { id: string; app: CardApp; label: string; detail?: string; selected: boolean; status?: "done" | "skipped" | "running" | "failed"; error?: string; undo?: { kind: "app" | "reminder"; id: string } };

/** Something @-mentioned with a message, kept as it was named then. */
export type MessageTag = { kind: "web" | "chief" | "mate" | "app"; id: string; label: string };

/** Enough of a message to show it quoted, even after it changes. */
export type Quote = { id: string; author: string; text: string };

export type Message = {
  id: string;
  /** "me", or the id of the mate who wrote it. */
  author: string;
  text: string;
  card?: Card;
  /** A mate's reply: its cards in order (what it's doing, what it needs, what it found). */
  cards?: Card[];
  /** Answers to its cards in flight here, by the card's place in the reply. */
  cardStatuses?: Record<number, CardStatus>;
  /** Files you sent with it. */
  files?: SentFile[];
  /** In a group, the message you were answering, as it read then. */
  replyTo?: Quote;
  /** Kept in the chat's pinned list. */
  pinned?: boolean;
  /** Your thumbs on a mate's reply. */
  rating?: "up" | "down";
  /** A mate's reply asked again: every version, with `text` the one showing (at `version`). */
  versions?: string[];
  version?: number;
  /** Yours, when it didn't go: it can be sent again. */
  failed?: boolean;
  /** Why it didn't go, in the API's words (out of usage, offline). */
  failedReason?: string;
  /** Yours, changed after sending. */
  edited?: boolean;
  /** What you @-mentioned with it: web search, Chief of Staff, mates, an app. */
  tags?: MessageTag[];
  /** Shown as a divider above the message. */
  day?: string;
  /** The stored message this row shows (one stored reply can be several rows in a group). */
  sourceId?: string;
  /** The server is still writing it: here, on another device, or in a routine. */
  live?: boolean;
  /** What the mate is doing right now, while a live reply works (its running step). */
  step?: string;
  /** The versions' stored ids, matching `versions`, for switching between them. */
  versionIds?: string[];
};

export type Chat = {
  id: string;
  kind: "mate" | "group" | "thread";
  title: string;
  mateIds: string[];
  /** The mate this chat is with, or the group's lead. */
  leadId: string;
  /** The line under the name in the sidebar. */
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
