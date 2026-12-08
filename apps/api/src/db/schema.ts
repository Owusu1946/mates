import {
  check,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  integer,
  boolean,
  uniqueIndex,
  bigserial,
  bigint,
  customType,
  vector,
  real,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { CodeItem } from "@muse-clone/code-core";
import type { DeckMeta, Slide, Source, ThemeInput } from "@muse-clone/decks";
import type { AppAppUse, AppUse, PageDoc, PageKind } from "@muse-clone/pages";
import type { PlanId } from "../usage/plans.js";
import type { BriefSection } from "../morning-brief.js";
import type { BriefLine } from "../morning-brief-sources.js";

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clerkUserId: text("clerk_user_id").notNull().unique(),
    displayName: text("display_name"),
    /** Memory switches; both default on, like ChatGPT's. */
    memoryEnabled: boolean("memory_enabled").notNull().default(true),
    autoMemory: boolean("auto_memory").notNull().default(true),
    /** Lets Cooper search past chats and shared files, like ChatGPT's "reference chat history". */
    historyRecall: boolean("history_recall").notNull().default(true),
    /** What the user told their lead mate about themselves, in their own words (onboarding or Memory). */
    bio: text("bio"),
    bioUpdatedAt: timestamp("bio_updated_at", { withTimezone: true }),
    /** When a mate was last invited to ask the user about themselves: at most once a day, first week only. */
    aboutAskedAt: timestamp("about_asked_at", { withTimezone: true }),
    /** The bio version (its bio_updated_at) last turned into memories; behind bio_updated_at means work is due. */
    bioProcessedAt: timestamp("bio_processed_at", { withTimezone: true }),
    /** Failed tries at the current bio version; the dispatcher gives up after a few. */
    bioAttempts: integer("bio_attempts").notNull().default(0),
    /** Held while one worker turns the bio into memories, so overlapping saves run one at a time. */
    bioLeaseUntil: timestamp("bio_lease_until", { withTimezone: true }),
    /** Mates learn habits from how you use them and offer to handle them ("What I've noticed"). */
    habitLearning: boolean("habit_learning").notNull().default(true),
    /** Also learn from connected apps (sent mail, calendar), through opt-in Composio triggers. */
    learnFromApps: boolean("learn_from_apps").notNull().default(false),
    /** A brief before calendar meetings with other people. */
    meetingPrep: boolean("meeting_prep").notNull().default(true),
    /** Observer triggers created for learning from apps, so they can be removed. */
    /** When the nightly habit miner last ran for them, and when their calendar was last read for meeting prep. */
    habitsMinedAt: timestamp("habits_mined_at", { withTimezone: true }),
    prepsSyncedAt: timestamp("preps_synced_at", { withTimezone: true }),
    observerTriggers: jsonb("observer_triggers").$type<{ toolkit: string; slug: string; triggerId: string }[]>().notNull().default([]),
    /**
     * The plan in force: the best of the person's active grants (plan_grants), kept here so every
     * reader stays a single column. Null means the server's DEFAULT_PLAN (see src/usage/plans.ts).
     */
    plan: text("plan").$type<PlanId>(),
    /** Which grant that plan comes from. */
    planSource: text("plan_source").$type<GrantKind>(),
    /** When the winning grant (or the next one to lapse) runs out; the dispatcher works the plan out again then. */
    planExpiresAt: timestamp("plan_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("profiles_clerk_user_id_idx").on(table.clerkUserId)],
);

export type Profile = typeof profiles.$inferSelect;

export const chats = pgTable(
  "chats",
  {
    id: text("id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    title: text("title").notNull().default("New chat"),
    status: text("status")
      .$type<"regular" | "archived">()
      .notNull()
      .default("regular"),
    /** "mate": one ongoing chat with a mate; "group": several mates; older chats stay "legacy". */
    kind: text("kind")
      .$type<"legacy" | "mate" | "group" | "routine">()
      .notNull()
      .default("legacy"),
    mateId: uuid("mate_id").references(() => mates.id, { onDelete: "cascade" }),
    leaderMateId: uuid("leader_mate_id").references(() => mates.id, { onDelete: "set null" }),
    /** Refreshed only while a client is foregrounded on this chat. */
    watchedAt: timestamp("watched_at", { withTimezone: true }),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("chats_user_updated_idx").on(table.clerkUserId, table.updatedAt),
    uniqueIndex("chats_mate_idx").on(table.mateId),
  ],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    parentId: text("parent_id"),
    message: jsonb("message").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.chatId, table.id] }),
    // The sidebar preview reads each chat's newest message.
    index("chat_messages_latest_idx").on(table.chatId, table.createdAt),
  ],
);

export const messageFeedback = pgTable("message_feedback", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  messageId: text("message_id").notNull(),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  runId: uuid("run_id").references(() => delegations.id, { onDelete: "set null" }),
  model: text("model"),
  rating: text("rating").$type<"up" | "down">().notNull(),
  reason: text("reason").$type<"wrong_answer" | "didnt_follow_instructions" | "too_slow" | "too_long" | "other">(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("message_feedback_user_message_idx").on(table.clerkUserId, table.messageId),
  index("message_feedback_created_rating_idx").on(table.createdAt, table.rating),
  check("message_feedback_rating_check", sql.raw("\"rating\" in ('up', 'down')")),
  check("message_feedback_reason_check", sql.raw("\"reason\" is null or \"reason\" in ('wrong_answer', 'didnt_follow_instructions', 'too_slow', 'too_long', 'other')")),
]);

export const integrationSessions = pgTable("integration_sessions", {
  clerkUserId: text("clerk_user_id").primaryKey(),
  sessionId: text("session_id").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    sessionId: text("session_id").notNull(),
    status: text("status").notNull(),
    pendingToolkit: text("pending_toolkit"),
    messages: jsonb("messages").$type<Record<string, unknown>[]>().notNull(),
    /** In a group, the hand-offs still to run after this mate, kept while it waits on the user. */
    groupQueue: jsonb("group_queue").$type<{ mateId: string; task: string; assignments: { mateId: string; task: string }[]; replies: { mateId?: string; name: string; text: string }[]; comparison?: { mateIds: string[]; failedIds: string[]; question: string } }>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("agent_runs_user_idx").on(table.clerkUserId)],
);

export const browserSessions = pgTable("browser_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  runId: uuid("run_id").notNull().references(() => agentRuns.id, { onDelete: "cascade" }),
  providerId: text("provider_id").notNull(),
  status: text("status").notNull().default("running"),
  url: text("url").notNull().default("about:blank"),
  title: text("title").notNull().default("Browser"),
  steps: jsonb("steps").$type<{ label: string; state: "running" | "done" | "waiting" | "error" }[]>().notNull().default([]),
  pendingAction: jsonb("pending_action").$type<Record<string, unknown>>(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** When the remote browser was launched, so its minutes can be metered when it closes. */
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const delegations = pgTable("delegations", {
  id: uuid("id").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  requestKey: text("request_key").notNull(),
  requestHash: text("request_hash").notNull(),
  request: jsonb("request").$type<Record<string, unknown>>().notNull(),
  assistantMessageId: text("assistant_message_id").notNull(),
  parentId: text("parent_id"),
  agentRunId: uuid("agent_run_id"),
  providerRunId: text("provider_run_id"),
  status: text("status").notNull().default("queued"),
  executionOwner: text("execution_owner").$type<"api" | "worker">(),
  executionGeneration: integer("execution_generation").notNull().default(0),
  resumeCheckpoint: boolean("resume_checkpoint").notNull().default(false),
  followupsQueuedAt: timestamp("followups_queued_at", { withTimezone: true }),
  blockedSince: timestamp("blocked_since", { withTimezone: true }),
  blockedReminderAt: timestamp("blocked_reminder_at", { withTimezone: true }),
  sequence: integer("sequence").notNull().default(0),
  content: jsonb("content").$type<Record<string, unknown>[]>().notNull().default([]),
  pendingTool: jsonb("pending_tool").$type<Record<string, unknown>>(),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  error: text("error"),
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("delegations_owner_key").on(t.clerkUserId, t.requestKey), index("delegations_owner_chat").on(t.clerkUserId, t.chatId), uniqueIndex("delegations_active_chat").on(t.chatId).where(sql`status IN ('queued','running')`)]);

export const submissionOutbox = pgTable("submission_outbox", {
  delegationId: uuid("delegation_id").primaryKey().references(() => delegations.id, { onDelete: "cascade" }),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
});

export const runEvents = pgTable("run_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  delegationId: uuid("delegation_id").notNull().references(() => delegations.id, { onDelete: "cascade" }),
  sequence: integer("sequence").notNull(),
  type: text("type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("run_events_sequence").on(t.delegationId, t.sequence)]);

/** One row per delegation so latency queries do not scan the full progress event history. */
export const runTimings = pgTable("run_timings", {
  delegationId: uuid("delegation_id").primaryKey().references(() => delegations.id, { onDelete: "cascade" }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  setupDoneAt: timestamp("setup_done_at", { withTimezone: true }),
  firstTokenAt: timestamp("first_token_at", { withTimezone: true }),
  firstTextAt: timestamp("first_text_at", { withTimezone: true }),
  doneAt: timestamp("done_at", { withTimezone: true }),
  clientFirstTextMs: integer("client_first_text_ms"),
  toolSteps: integer("tool_steps").notNull().default(0),
}, (t) => [index("run_timings_submitted_idx").on(t.submittedAt)]);

export const routines = pgTable("routines", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  spec: jsonb("spec").$type<Record<string, unknown>>().notNull(),
  status: text("status").notNull().default("draft"),
  version: integer("version").notNull().default(1),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("routines_due").on(t.status, t.nextRunAt), index("routines_owner").on(t.clerkUserId)]);

/** One system brief per person. Ordinary user-created routines remain separate. */
export const morningBriefSettings = pgTable("morning_brief_settings", {
  clerkUserId: text("clerk_user_id").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  time: text("time").notNull().default("07:00"),
  timezone: text("timezone").notNull(),
  weekends: text("weekends").$type<"full" | "light" | "off">().notNull().default("light"),
  sections: jsonb("sections").$type<BriefSection[]>().notNull(),
  mutedSections: jsonb("muted_sections").$type<BriefSection[]>().notNull().default([]),
  commuteOrigin: text("commute_origin"),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("morning_brief_due").on(t.enabled, t.nextRunAt)]);

/** A durable local-day occurrence. A stable message ID and one push claim survive worker retries. */
export const morningBriefs = pgTable("morning_briefs", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  localDay: text("local_day").notNull(),
  timezone: text("timezone").notNull(),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  status: text("status").$type<"queued" | "running" | "posted" | "skipped" | "failed">().notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  lines: jsonb("lines").$type<BriefLine[]>(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  pushAttemptedAt: timestamp("push_attempted_at", { withTimezone: true }),
  pushAcceptedAt: timestamp("push_accepted_at", { withTimezone: true }),
  viewedAt: timestamp("viewed_at", { withTimezone: true }),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("morning_briefs_user_day").on(t.clerkUserId, t.localDay), index("morning_briefs_queue").on(t.status, t.leaseUntil)]);

export type WatchStatus = "active" | "paused" | "fired" | "expired" | "cancelled" | "failed";
export type WatchEvidence = { url: string | null; quote: string };
export type WatchTrigger = { toolkit: string; slug: string; triggerId: string; config: Record<string, unknown> };

/**
 * "Watch for X, then do Y". A web watch is checked on a timer (a search, then the model judges the
 * results against the condition and the baseline); an app watch listens for a Composio trigger
 * event. When the condition is met it fires once: a push, then a run in its chat that does the
 * action the user approved when they set it up.
 */
export const watches = pgTable("watches", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  kind: text("kind").$type<"web" | "app">().notNull(),
  /** What to watch for, in plain words. */
  condition: text("condition").notNull(),
  /** What to do when it happens: approved by the user when the watch was set up. */
  action: text("action").notNull(),
  /** True only when the user explicitly asked for this watch to bypass quiet hours. */
  urgent: boolean("urgent").notNull().default(false),
  /** The user's own words when they asked. */
  request: text("request").notNull().default(""),
  status: text("status").$type<WatchStatus>().notNull().default("active"),
  intervalMinutes: integer("interval_minutes").notNull(),
  nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  /** The searches a web check runs, written once at setup. */
  queries: jsonb("queries").$type<string[]>().notNull().default([]),
  /** What was true when the watch was set up ("BTC $96,400"), so "a 5% drop" has a starting point. */
  baseline: text("baseline"),
  /** The latest check's one-line status, for the card. */
  lastNote: text("last_note"),
  checks: integer("checks").notNull().default(0),
  firedAt: timestamp("fired_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** Set when the expiry warning has been sent, so it's sent once. */
  warnedAt: timestamp("warned_at", { withTimezone: true }),
  trigger: jsonb("trigger").$type<WatchTrigger>(),
  /** Met, but its chat was busy: the run starts on the next tick, without checking again. */
  pendingFire: jsonb("pending_fire").$type<{ note: string; evidence: WatchEvidence[] }>(),
  /** The user's timezone when they set it up, for the run that carries out the action. */
  timezone: text("timezone"),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("watches_due_idx").on(t.status, t.nextCheckAt),
  index("watches_owner_idx").on(t.clerkUserId, t.createdAt),
]);

/** A watch's recent history: each check, each app event, and the firing. Kept short per watch. */
export const watchEvents = pgTable("watch_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  watchId: uuid("watch_id").notNull().references(() => watches.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"setup" | "check" | "event" | "fired" | "error">().notNull(),
  met: boolean("met").notNull().default(false),
  note: text("note").notNull().default(""),
  evidence: jsonb("evidence").$type<WatchEvidence[]>().notNull().default([]),
  /** The app event's own id, so a redelivered event is handled once. */
  eventId: text("event_id"),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("watch_events_watch_idx").on(t.watchId, t.at),
  uniqueIndex("watch_events_event_idx").on(t.watchId, t.eventId),
]);

export const routineOccurrences = pgTable("routine_occurrences", {
  id: uuid("id").defaultRandom().primaryKey(),
  routineId: uuid("routine_id").notNull().references(() => routines.id, { onDelete: "cascade" }),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  version: integer("version").notNull(),
  delegationId: uuid("delegation_id").notNull().references(() => delegations.id),
}, (t) => [uniqueIndex("routine_occurrence_key").on(t.routineId, t.scheduledFor, t.version)]);

export const findings = pgTable("findings", {
  delegationId: uuid("delegation_id").primaryKey().references(() => delegations.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("findings_owner").on(t.clerkUserId, t.createdAt)]);

export const deviceTokens = pgTable("device_tokens", {
  token: text("token").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  timezone: text("timezone").notNull().default("Africa/Accra"),
  quietStart: integer("quiet_start").notNull().default(22),
  quietEnd: integer("quiet_end").notNull().default(8),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const deliveries = pgTable("deliveries", {
  id: uuid("id").defaultRandom().primaryKey(),
  delegationId: uuid("delegation_id").notNull().references(() => delegations.id, { onDelete: "cascade" }),
  token: text("token").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  receiptId: text("receipt_id"),
  error: text("error"),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("delivery_result_device").on(t.delegationId, t.token)]);

// Hex in both directions so bytes survive the Neon HTTP driver's JSON transport.
const bytea = customType<{ data: Buffer; driverData: string | Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => `\\x${value.toString("hex")}`,
  fromDriver: (value) => (Buffer.isBuffer(value) ? value : Buffer.from(String(value).replace(/^\\x/, ""), "hex")),
});

export const attachments = pgTable("attachments", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  /** Set when first sent, so a chat can list everything shared in it beyond the context window. */
  chatId: text("chat_id"),
  /** Written once by the model after upload; older turns reuse it instead of resending bytes. */
  description: text("description"),
  contentText: text("content_text"),
  analyzedAt: timestamp("analyzed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("attachments_user_idx").on(t.clerkUserId), index("attachments_chat_idx").on(t.clerkUserId, t.chatId)]);

/** Durable facts Cooper keeps about its user, visible and editable in Settings → Memory. */
export const memories = pgTable("memories", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  text: text("text").notNull(),
  category: text("category").notNull().default("other"),
  /** 1 = minor detail, 3 = core to who the user is; ranks the always-included profile. */
  importance: integer("importance").notNull().default(2),
  /** "explicit" when the user asked, "auto" when a mate chose to remember, "bio" from the user's own about-me, "briefing" when a new mate was briefed. */
  source: text("source").notNull().default("explicit"),
  /** Null: shared by every mate. Set: that mate's own note for its role (a money mate's budgets). */
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  sourceChatId: text("source_chat_id"),
  /** Null until embedded; rows are backfilled on the next read. */
  embedding: vector("embedding", { dimensions: 1536 }),
  useCount: integer("use_count").notNull().default(0),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("memories_user_idx").on(t.clerkUserId, t.updatedAt),
  index("memories_user_mate_idx").on(t.clerkUserId, t.mateId),
  index("memories_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
]);

/** Searchable moments from past chats: finished exchanges and analyzed files. */
export const recallEntries = pgTable("recall_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  // Deleting a chat removes what Cooper can recall from it.
  chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"exchange" | "attachment">().notNull(),
  delegationId: uuid("delegation_id").references(() => delegations.id, { onDelete: "cascade" }),
  attachmentId: uuid("attachment_id").references(() => attachments.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  embedding: vector("embedding", { dimensions: 1536 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("recall_user_idx").on(t.clerkUserId, t.createdAt),
  index("recall_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  uniqueIndex("recall_delegation_idx").on(t.delegationId),
  uniqueIndex("recall_attachment_idx").on(t.attachmentId),
]);

/** Cooper's own reminders: a push at a set time, no agent run needed to deliver one. */
export const reminders = pgTable("reminders", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id"),
  title: text("title").notNull(),
  body: text("body"),
  /** Opened from the notification, e.g. the Meet link of the event it is about. */
  link: text("link"),
  remindAt: timestamp("remind_at", { withTimezone: true }).notNull(),
  status: text("status").$type<"pending" | "sending" | "sent" | "cancelled" | "failed">().notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("reminders_due_idx").on(t.status, t.remindAt), index("reminders_user_idx").on(t.clerkUserId, t.remindAt)]);

/** The stored inverse of an action Cooper took without asking, so the user can undo it. */
export const undoActions = pgTable("undo_actions", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  /** The Composio session that made the change, so the undo uses the same account. */
  sessionId: text("session_id").notNull(),
  toolSlug: text("tool_slug").notNull(),
  arguments: jsonb("arguments").$type<Record<string, unknown>>().notNull(),
  status: text("status").$type<"available" | "done" | "failed">().notNull().default("available"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("undo_user_idx").on(t.clerkUserId)]);

/**
 * "Always allow": a kind of action (send, share, delete, change) in one app, to one person or to
 * no one in particular (target ""), that mates may do without asking. Never money.
 */
export const actionGrants = pgTable("action_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  category: text("category").notNull(),
  toolkit: text("toolkit").notNull(),
  target: text("target").notNull().default(""),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("action_grants_unique_idx").on(t.clerkUserId, t.category, t.toolkit, t.target)]);

/** AI mates the user creates; each has one ongoing chat, and can be grouped with others. */
export const mates = pgTable("mates", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("companion"),
  roleDescription: text("role_description").notNull().default(""),
  color: text("color").notNull().default("amber"),
  /** The mascot silhouette, one of MATE_SHAPES in mates.ts; hexagon for Cooper and older mates. */
  shape: text("shape").notNull().default("hexagon"),
  /** The lead mate: provisioned for every user, cannot be deleted. */
  isDefault: boolean("is_default").notNull().default(false),
  /** When the user named and styled their lead mate; null means the setup screen is still due. */
  setupAt: timestamp("setup_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("mates_user_name_idx").on(t.clerkUserId, sql`lower(${t.name})`),
  uniqueIndex("mates_user_default_idx").on(t.clerkUserId).where(sql`${t.isDefault}`),
]);

/** Per-mate controls for proactive notifications. The active timezone follows the user's devices. */
export const mateNotificationSettings = pgTable("mate_notification_settings", {
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id").notNull().references(() => mates.id, { onDelete: "cascade" }),
  mode: text("mode").$type<"normal" | "urgent_only" | "off">().notNull().default("normal"),
  quietStart: text("quiet_start").notNull().default("22:00"),
  quietEnd: text("quiet_end").notNull().default("07:00"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.clerkUserId, t.mateId] }),
  check("mate_notification_settings_mode_check", sql`${t.mode} IN ('normal', 'urgent_only', 'off')`),
  check("mate_notification_settings_start_check", sql`${t.quietStart} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
  check("mate_notification_settings_end_check", sql`${t.quietEnd} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
]);

/** One durable record per proactive push, also used to reserve the daily budget atomically. */
export const proactiveNotifications = pgTable("proactive_notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id").notNull().references(() => mates.id, { onDelete: "cascade" }),
  sourceKey: text("source_key").notNull().unique(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  urgent: boolean("urgent").notNull().default(false),
  status: text("status").$type<"queued" | "quiet" | "brief" | "sending" | "sent" | "failed" | "uncertain" | "suppressed" | "included">().notNull().default("queued"),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("proactive_notifications_due_idx").on(t.status, t.nextAttemptAt),
  index("proactive_notifications_budget_idx").on(t.clerkUserId, t.mateId, t.sentAt),
  check("proactive_notifications_status_check", sql`${t.status} IN ('queued', 'quiet', 'brief', 'sending', 'sent', 'failed', 'uncertain', 'suppressed', 'included')`),
]);

export const groupMembers = pgTable("group_members", {
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  mateId: uuid("mate_id").notNull().references(() => mates.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.chatId, t.mateId] }), index("group_members_mate_idx").on(t.mateId)]);

/** Mates a user has brought into an existing one-to-one chat, without making it a group chat. */
export const chatCollaborators = pgTable("chat_collaborators", {
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  mateId: uuid("mate_id").notNull().references(() => mates.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
  /** Set when the user removes the mate. A later mention clears it; an in-flight run does not. */
  removedAt: timestamp("removed_at", { withTimezone: true }),
}, (t) => [primaryKey({ columns: [t.chatId, t.mateId] }), index("chat_collaborators_mate_idx").on(t.mateId)]);

/** A goal a group of mates works on by itself, round after round, until the leader finishes it. */
export const missions = pgTable("missions", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  goal: text("goal").notNull(),
  status: text("status").$type<"running" | "needs_input" | "paused" | "done" | "stopped">().notNull().default("running"),
  round: integer("round").notNull().default(0),
  /** Rounds in a row that changed no notes; three trigger a check-in instead of looping. */
  idleRounds: integer("idle_rounds").notNull().default(0),
  question: text("question"),
  summary: text("summary"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("missions_user_idx").on(t.clerkUserId, t.updatedAt),
  // One live mission per group.
  uniqueIndex("missions_live_chat_idx").on(t.chatId).where(sql`status IN ('running','needs_input','paused')`),
]);

/** The team's shared workspace: each mate writes its part, the others build on it. */
export const missionNotes = pgTable("mission_notes", {
  id: uuid("id").defaultRandom().primaryKey(),
  missionId: uuid("mission_id").notNull().references(() => missions.id, { onDelete: "cascade" }),
  authorMateId: uuid("author_mate_id").references(() => mates.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  content: text("content").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("mission_notes_title_idx").on(t.missionId, sql`lower(${t.title})`)]);

/**
 * A voice call with one or more mates. The phone joins a LiveKit room; the voice agent speaks
 * for the mates and reports the transcript here when the call ends.
 */
export type MeetingInfo = {
  url: string;
  botId?: string;
  botStatus?: string;
  userName?: string;
  timezone?: string;
  slack?: { teamId: string; channelId: string; threadTs: string };
  /** SHA-256 of the bot page's token: the page proves it belongs to this meeting without a shared secret. */
  pageKey?: string;
  /** The deck the mate is presenting, and how: as its screen share, or on its tile when sharing is refused. */
  presentation?: { deckId: string; slide: number; mode: "screenshare" | "tile"; version: number; startedAt: string } | null;
};

export const calls = pgTable("calls", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  /** The chat the call was started from; its card lands here. */
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  leadMateId: uuid("lead_mate_id").references(() => mates.id, { onDelete: "set null" }),
  mateIds: jsonb("mate_ids").$type<string[]>().notNull().default([]),
  roomName: text("room_name").notNull(),
  /** A call with the user in the app, or a meeting a mate joined (Google Meet, Zoom, Teams) through Recall. */
  kind: text("kind").$type<"call" | "meeting">().notNull().default("call"),
  /** Meetings only: where, Recall's bot, and where the notes also go (the Slack thread it was asked from). */
  meeting: jsonb("meeting").$type<MeetingInfo>(),
  status: text("status").$type<"ringing" | "live" | "ended" | "failed">().notNull().default("ringing"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  durationSec: integer("duration_sec"),
  summary: text("summary"),
  actionItems: jsonb("action_items").$type<string[]>(),
  transcript: jsonb("transcript").$type<{ speaker: string; text: string; at: string }[]>(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("calls_owner_idx").on(t.clerkUserId, t.createdAt), uniqueIndex("calls_room_idx").on(t.roomName)]);

/**
 * The mission's work board: one task per row, owned by a mate, with what "done" means and what it
 * waits on. The leader plans and reviews tasks; mates do them, in parallel when they're independent.
 */
export const missionTasks = pgTable("mission_tasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  missionId: uuid("mission_id").notNull().references(() => missions.id, { onDelete: "cascade" }),
  /** Null when the owner was deleted; the leader reassigns it next round. */
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  objective: text("objective").notNull(),
  doneWhen: text("done_when").notNull().default(""),
  /** Ids of tasks that must be done first. */
  dependsOn: jsonb("depends_on").$type<string[]>().notNull().default([]),
  status: text("status").$type<"queued" | "working" | "review" | "done" | "failed" | "waiting" | "cancelled">().notNull().default("queued"),
  /** Runs that errored or timed out; revisions the leader asked for. Both are capped. */
  attempts: integer("attempts").notNull().default(0),
  revisions: integer("revisions").notNull().default(0),
  /** The leader's latest review note, given to the mate on a revision. */
  feedback: text("feedback"),
  /** The agent run of a task paused on the user (e.g. connect an app), for resuming it. */
  agentRunId: uuid("agent_run_id"),
  position: integer("position").notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("mission_tasks_mission_idx").on(t.missionId, t.position), index("mission_tasks_run_idx").on(t.agentRunId)]);

/** A GitHub App installation the user made, giving the mates' bot access to some repos. */
export const githubInstallations = pgTable("github_installations", {
  installationId: bigint("installation_id", { mode: "number" }).primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  accountLogin: text("account_login").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("github_installations_user_idx").on(t.clerkUserId)]);

export type CodeRunStatus = "queued" | "cloning" | "coding" | "checking" | "pushing" | "done" | "failed" | "cancelled";
export type CodeCheck = { name: string; command: string; passed: boolean; output: string };
/** One line of what the computer is doing right now ("Editing src/app.ts"). */
export type CodeActivity = { at: string; text: string };
/** Things a run wants the person to know: checks already failing on the base, or diff warnings. */
export type CodeNote = { kind: "already_failing" | "still_failing" | "warning" | "install_failed" | "out_of_time"; text: string };

/** One job on the mates' computer: clone a repo, make a change, check it, open a pull request. */
export const codeRuns = pgTable("code_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  /** The chat message whose card shows this run's progress. */
  messageId: text("message_id"),
  installationId: bigint("installation_id", { mode: "number" }).notNull(),
  repo: text("repo").notNull(),
  baseBranch: text("base_branch").notNull(),
  branch: text("branch").notNull(),
  task: text("task").notNull(),
  status: text("status").$type<CodeRunStatus>().notNull().default("queued"),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  checks: jsonb("checks").$type<CodeCheck[]>().notNull().default([]),
  /** The latest activity lines, newest last; capped so the row stays small. */
  activity: jsonb("activity").$type<CodeActivity[]>().notNull().default([]),
  /** What the run spent on the coding model, read from its capped key; null until known. */
  costUsd: real("cost_usd"),
  prNumber: integer("pr_number"),
  prUrl: text("pr_url"),
  summary: text("summary"),
  sandboxId: text("sandbox_id"),
  /**
   * Where the coder listens while the run is live, and its session, so a message or an approval
   * from the app reaches it. Its password is derived from the run id, never stored (`code-session.ts`).
   */
  engineUrl: text("engine_url"),
  engineSession: text("engine_session"),
  /** The run's OpenRouter key, by hash, so a run the worker lost can still be cleaned up. */
  runKeyHash: text("run_key_hash"),
  /** Opened as a draft: checks still failing, or the run ran out of time. */
  draft: boolean("draft").notNull().default(false),
  installFailed: boolean("install_failed").notNull().default(false),
  notes: jsonb("notes").$type<CodeNote[]>().notNull().default([]),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("code_runs_user_idx").on(t.clerkUserId, t.createdAt),
  // Two runs pushing to one branch would race; a follow-up waits for the active run to end.
  uniqueIndex("code_runs_active_branch_idx").on(t.repo, t.branch).where(sql`status IN ('queued','cloning','coding','checking','pushing')`),
]);

/**
 * What a coding run did, one row per command, edit, search, reply or approval (`CodeItem` in
 * @muse-clone/code-core). A row is replaced as the thing it describes moves on.
 */
export const codeRunItems = pgTable("code_run_items", {
  runId: uuid("run_id").notNull().references(() => codeRuns.id, { onDelete: "cascade" }),
  itemId: text("item_id").notNull(),
  /** Order of first appearance, so the timeline reads in the order things started. */
  seq: integer("seq").notNull(),
  turn: integer("turn").notNull(),
  type: text("type").notNull(),
  status: text("status").notNull(),
  item: jsonb("item").$type<CodeItem>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.runId, t.itemId] }),
  // The live view asks for what changed since it last looked.
  index("code_run_items_updated_idx").on(t.runId, t.updatedAt),
]);

/** A repo's check results on one commit, so later runs on the same base skip re-running them. */
export const codeCheckBaselines = pgTable("code_check_baselines", {
  repo: text("repo").notNull(),
  sha: text("sha").notNull(),
  results: jsonb("results").$type<CodeCheck[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.repo, t.sha] })]);

export type ComputerState = "off" | "starting" | "on" | "stopping" | "archived" | "error";
export type ComputerGoalStatus = "queued" | "running" | "waiting" | "done" | "failed" | "cancelled";
export type ComputerWaitingFor = "login" | "approval" | "question" | "user_control";
export type ComputerPlace = "cloud" | "pc";
export type ComputerStep = { at: string; label: string };
export type ComputerEvidence = { label: string; url?: string };

/** Each user's one desktop, shared by their mates. Stopped when idle; its disk keeps logins and files. */
export const computers = pgTable("computers", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull().unique(),
  provider: text("provider").notNull().default("e2b"),
  /** The provider's sandbox id; null until the first start creates it. */
  providerId: text("provider_id"),
  snapshot: text("snapshot"),
  state: text("state").$type<ComputerState>().notNull().default("off"),
  /** When it last turned on, so the stop can meter exactly that span (and only once). */
  onSince: timestamp("on_since", { withTimezone: true }),
  /** How far its time on has been charged; the rest of the span is charged each minute and at the stop. */
  chargedUntil: timestamp("charged_until", { withTimezone: true }),
  lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
  /** The live view's last poll: someone watching means the mate works at a pace people can follow. */
  lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
  controller: text("controller").$type<"mate" | "user">().notNull().default("mate"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** One thing a mate does on the computer, from a one-sentence goal to its receipt. */
export const computerGoals = pgTable("computer_goals", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  computerId: uuid("computer_id").notNull().references(() => computers.id, { onDelete: "cascade" }),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  goal: text("goal").notNull(),
  /** Where it runs: the cloud computer, or the user's own PC through the desktop app (pc/pc-link.ts). */
  place: text("place").$type<ComputerPlace>().notNull().default("cloud"),
  status: text("status").$type<ComputerGoalStatus>().notNull().default("queued"),
  waitingFor: text("waiting_for").$type<ComputerWaitingFor>(),
  /** What the mate asked (a login, an approval, a question); shown on the card while waiting. */
  question: text("question"),
  /** The user's answer: "approve", "decline", "continue", or their typed reply. */
  reply: text("reply"),
  /** Intents the user approved during this goal, so the same click isn't asked about twice. */
  approvals: jsonb("approvals").$type<string[]>().notNull().default([]),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  steps: jsonb("steps").$type<ComputerStep[]>().notNull().default([]),
  summary: text("summary"),
  evidence: jsonb("evidence").$type<ComputerEvidence[]>().notNull().default([]),
  /** Files it made, brought back to the chat as attachments (computer-files.ts), or named with why not. */
  files: jsonb("files").$type<{ name: string; size: number; id?: string; contentType?: string; skipped?: "too_big" | "type" | "limit" }[]>().notNull().default([]),
  recordingPath: text("recording_path"),
  model: text("model"),
  costUsd: real("cost_usd"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("computer_goals_user_idx").on(t.clerkUserId, t.createdAt),
  // The lease: one mouse, so one live goal per computer. A second goal waits as queued elsewhere.
  uniqueIndex("computer_goals_active_idx").on(t.computerId).where(sql`status IN ('running','waiting')`),
]);

export type DeckStatus = "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";

/** A slide deck a mate builds and edits. `slides` is the current version; every version is in `deck_versions`. */
export const decks = pgTable("decks", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  /** What the user asked for, with the facts the mate gathered; the brief every slide is written from. */
  request: jsonb("request").$type<DeckRequest>().notNull(),
  status: text("status").$type<DeckStatus>().notNull().default("queued"),
  theme: jsonb("theme").$type<ThemeInput>().notNull(),
  /** Wordmark, event and presenter, shown on the cover and in the footer. */
  meta: jsonb("meta").$type<DeckMeta>().notNull().default({ wordmark: null, event: null, presenter: null }),
  slides: jsonb("slides").$type<Slide[]>().notNull().default([]),
  sources: jsonb("sources").$type<Source[]>().notNull().default([]),
  version: integer("version").notNull().default(0),
  /** Slides written so far while building, out of `total`, for the live card. */
  built: integer("built").notNull().default(0),
  total: integer("total").notNull().default(0),
  /** What the deck has cost on the model so far, edits included. */
  costUsd: real("cost_usd").notNull().default(0),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("decks_user_idx").on(t.clerkUserId, t.createdAt),
  index("decks_chat_idx").on(t.chatId, t.createdAt),
]);

export type DeckRequest = { topic: string; audience: string | null; slideCount: number | null; facts: { text: string; url: string | null }[] };

/** Every saved version of a deck, so any change can be undone. */
export const deckVersions = pgTable("deck_versions", {
  deckId: uuid("deck_id").notNull().references(() => decks.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  title: text("title").notNull(),
  theme: jsonb("theme").$type<ThemeInput>().notNull(),
  slides: jsonb("slides").$type<Slide[]>().notNull(),
  /** The change that made this version; null for the first build. */
  instruction: text("instruction"),
  costUsd: real("cost_usd").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.deckId, t.version] })]);

/**
 * Landing-site page views. No cookies, no IPs: `visitor` is a salted daily hash, so it counts a
 * person once a day and can't be traced back to them.
 */
export const siteVisits = pgTable("site_visits", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  path: text("path").notNull(),
  referrer: text("referrer"),
  device: text("device").$type<"mobile" | "tablet" | "desktop">().notNull(),
  visitor: text("visitor").notNull(),
}, (t) => [index("site_visits_at_idx").on(t.at)]);

/** People waiting for the app, from the landing page's waitlist. One row per email. */
export const waitlist = pgTable("waitlist", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  email: text("email").notNull().unique(),
  referrer: text("referrer"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** A Slack workspace that installed the Mates app. The bot token is encrypted at rest (SLACK_TOKEN_KEY). */
export const slackInstalls = pgTable("slack_installs", {
  teamId: text("team_id").primaryKey(),
  teamName: text("team_name").notNull(),
  botUserId: text("bot_user_id").notNull(),
  botTokenEnc: text("bot_token_enc").notNull(),
  installedBy: text("installed_by").notNull(),
  installedAt: timestamp("installed_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Who a Slack user is in Mates: their messages reach this user's mates, and only they can approve. */
export const slackLinks = pgTable("slack_links", {
  teamId: text("team_id").notNull().references(() => slackInstalls.teamId, { onDelete: "cascade" }),
  slackUserId: text("slack_user_id").notNull(),
  clerkUserId: text("clerk_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.teamId, t.slackUserId] }), index("slack_links_user_idx").on(t.clerkUserId)]);

/**
 * A run started from Slack and where its answer goes: the thread, and the mate's "On it…" message
 * that the answer replaces. `deliveredAt` stays empty until the result has been posted.
 */
export const slackRuns = pgTable("slack_runs", {
  delegationId: uuid("delegation_id").primaryKey().references(() => delegations.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull().references(() => slackInstalls.teamId, { onDelete: "cascade" }),
  channelId: text("channel_id").notNull(),
  threadTs: text("thread_ts").notNull(),
  statusTs: text("status_ts"),
  mateId: uuid("mate_id").notNull(),
  clerkUserId: text("clerk_user_id").notNull(),
  slackUserId: text("slack_user_id").notNull(),
  /** The person's own message, so the mate can react to it (👀 then ✅). Empty for /mates. */
  askTs: text("ask_ts"),
  attempts: integer("attempts").notNull().default(0),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  deliveredStatus: text("delivered_status"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("slack_runs_pending_idx").on(t.deliveredAt), index("slack_runs_thread_idx").on(t.teamId, t.channelId, t.threadTs)]);

/**
 * Asks that arrived while the mate was still busy. Each starts, oldest first, as soon as that mate's
 * chat is free; `ask` holds everything needed to start it as if it had just been sent.
 */
export const slackQueue = pgTable("slack_queue", {
  id: uuid("id").primaryKey().defaultRandom(),
  teamId: text("team_id").notNull().references(() => slackInstalls.teamId, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id").notNull(),
  ask: jsonb("ask").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("slack_queue_mate_idx").on(t.mateId, t.createdAt)]);

/**
 * A phone number (or the email an iPhone iMessages from) that texts the Mates number, linked to one
 * account by texting it a code (texting/). `chatId` is Linq's chat with that handle. The mate you
 * named last answers follow-ups for a while (`lastMate…`). `optedOutAt` is a "stop texting me" said
 * in words; Linq itself blocks the keywords (STOP, …) and the chat's health says so.
 */
export const textLinks = pgTable("text_links", {
  handle: text("handle").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id"),
  linkedAt: timestamp("linked_at", { withTimezone: true }).defaultNow().notNull(),
  optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
  lastMateId: uuid("last_mate_id"),
  lastMateAt: timestamp("last_mate_at", { withTimezone: true }),
  cardSharedAt: timestamp("card_shared_at", { withTimezone: true }),
  /** Texts the mates sent first since the person last replied, for Linq's back-off (texting.logic.ts nudgeFor). */
  nudgesUnanswered: integer("nudges_unanswered").default(0).notNull(),
  lastNudgeAt: timestamp("last_nudge_at", { withTimezone: true }),
  /** The day (UTC) nudgesToday counts. */
  nudgeDay: text("nudge_day"),
  nudgesToday: integer("nudges_today").default(0).notNull(),
}, (t) => [index("text_links_user_idx").on(t.clerkUserId)]);

/** A short-lived code the app shows; texting `LINK <code>` from a phone links that phone. */
export const textLinkCodes = pgTable("text_link_codes", {
  code: text("code").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("text_link_codes_user_idx").on(t.clerkUserId)]);

/** The once-a-day replies to someone we can't help yet (not linked, or not on a plan with texting). */
export const textNotices = pgTable("text_notices", {
  handle: text("handle").notNull(),
  kind: text("kind").$type<"unlinked" | "plan">().notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.handle, t.kind] })]);

/** Webhook events and messages already handled: Linq delivers at least once. */
export const textEvents = pgTable("text_events", {
  id: text("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** A run started from a text: its answer goes back as texts once it's done (texting/delivery). */
export const textRuns = pgTable("text_runs", {
  delegationId: uuid("delegation_id").primaryKey().references(() => delegations.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  handle: text("handle").notNull(),
  chatId: text("chat_id").notNull(),
  mateId: uuid("mate_id").notNull(),
  /** The text it answers, for a reply that points back at it. */
  messageId: text("message_id").notNull(),
  attempts: integer("attempts").notNull().default(0),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  deliveredStatus: text("delivered_status"),
  /** They asked with a voice note, so the answer goes back as one (texting/voice.ts). */
  voice: boolean("voice").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("text_runs_pending_idx").on(t.deliveredAt)]);

/** Texts that arrived while the mate was busy; each starts as soon as that mate is free. */
export const textQueue = pgTable("text_queue", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id").notNull(),
  ask: jsonb("ask").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("text_queue_mate_idx").on(t.mateId, t.createdAt)]);

/** Each Linq line's reputation, from phone_number.status_updated: sending pauses on DELIVERY_LIMITED. */
export const textLines = pgTable("text_lines", {
  phoneNumber: text("phone_number").primaryKey(),
  state: text("state").notNull(),
  reasonCodes: jsonb("reason_codes").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Every cost one person caused, one row each: a model step, a call's minutes, a web search. The
 * single source of truth for usage limits and for what each plan really costs us. `costMicros` is
 * millionths of a US dollar; `estimated` marks costs priced from our own table rather than reported
 * by the provider. The idempotency key keeps a retried worker from charging twice.
 */
export const usageEvents = pgTable("usage_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  source: text("source").$type<UsageSource>().notNull(),
  provider: text("provider").$type<UsageProvider>().notNull(),
  /** The model for LLM work, empty for the rest. */
  model: text("model").notNull().default(""),
  /** The plan they were on when it happened, so margins stay right after a plan change. */
  plan: text("plan").$type<PlanId>().notNull(),
  /** The run, call, deck or code run it belongs to. */
  ref: text("ref"),
  costMicros: bigint("cost_micros", { mode: "number" }).notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  cachedTokens: integer("cached_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  seconds: integer("seconds").notNull().default(0),
  estimated: boolean("estimated").notNull().default(false),
  priceVersion: integer("price_version"),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("usage_events_user_idx").on(t.clerkUserId, t.createdAt),
  index("usage_events_created_idx").on(t.createdAt),
]);

export type UsageSource = "chat" | "routine" | "call" | "meeting" | "deck" | "code" | "browser" | "search" | "attachment" | "transcribe" | "memory" | "embed" | "watch" | "habit" | "prep" | "rides" | "review" | "computer" | "friend" | "page";
export type UsageProvider = "openrouter" | "livekit" | "recall" | "browserbase" | "modal" | "parallel" | "deepgram" | "sail" | "daytona" | "e2b";

/**
 * The two refilling allowances. A window starts with the first use after the last one ended and
 * resets exactly 5 hours (or 7 days) later; both are charged on every event, and a plan without a
 * 5-hour limit (Max) simply never checks that row.
 */
export const usageWindows = pgTable("usage_windows", {
  clerkUserId: text("clerk_user_id").notNull(),
  kind: text("kind").$type<"5h" | "week">().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  resetsAt: timestamp("resets_at", { withTimezone: true }).notNull(),
  spentMicros: bigint("spent_micros", { mode: "number" }).notNull().default(0),
}, (t) => [primaryKey({ columns: [t.clerkUserId, t.kind] })]);

/** Daily totals of the ledger, kept in step with every event, so dashboards never scan it. */
export const usageDaily = pgTable("usage_daily", {
  day: text("day").notNull(),
  clerkUserId: text("clerk_user_id").notNull(),
  plan: text("plan").$type<PlanId>().notNull(),
  source: text("source").$type<UsageSource>().notNull(),
  provider: text("provider").$type<UsageProvider>().notNull(),
  model: text("model").notNull().default(""),
  costMicros: bigint("cost_micros", { mode: "number" }).notNull().default(0),
  inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
  cachedTokens: bigint("cached_tokens", { mode: "number" }).notNull().default(0),
  outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
  seconds: bigint("seconds", { mode: "number" }).notNull().default(0),
  events: integer("events").notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.day, t.clerkUserId, t.plan, t.source, t.provider, t.model] }),
  index("usage_daily_day_idx").on(t.day),
]);

/**
 * What a person paid for a stretch of time: written by hand (list price) until payments exist, then
 * by the store's webhook with the real amounts. Net revenue is gross minus the store's cut.
 */
export const planPeriods = pgTable("plan_periods", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  plan: text("plan").$type<PlanId>().notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  grossMicros: bigint("gross_micros", { mode: "number" }).notNull(),
  storeFeeMicros: bigint("store_fee_micros", { mode: "number" }).notNull().default(0),
  source: text("source").$type<"manual" | "revenuecat">().notNull().default("manual"),
  /** The store's transaction id, so a replayed webhook can't record a payment twice. */
  externalId: text("external_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("plan_periods_user_idx").on(t.clerkUserId, t.startsAt), index("plan_periods_starts_idx").on(t.startsAt)]);

/** Monthly bills that aren't any one person's (hosting, base fees), entered by hand for profit. */
export const fixedCosts = pgTable("fixed_costs", {
  id: uuid("id").defaultRandom().primaryKey(),
  /** The month it belongs to, as YYYY-MM. */
  month: text("month").notNull(),
  vendor: text("vendor").notNull(),
  amountMicros: bigint("amount_micros", { mode: "number" }).notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("fixed_costs_month_vendor_idx").on(t.month, t.vendor)]);

// ---- Habits: what mates learn about how you work --------------------------------------------------

export type ActivityKind = "ask" | "app_action" | "app_event" | "call" | "meeting" | "read";

/**
 * What happened and when, normalised, so patterns can be found: what you asked, what mates did in
 * your apps, calls and meetings, what you opened in the app, and (opt-in) events from your apps.
 * Metadata only, never message bodies; kept 90 days.
 */
export const activityEvents = pgTable("activity_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id"),
  chatId: text("chat_id"),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  /** Local weekday (1 = Monday … 7 = Sunday), hour and minute, in the user's timezone at the time. */
  localDow: integer("local_dow").notNull(),
  localHour: integer("local_hour").notNull(),
  localMinute: integer("local_minute").notNull().default(0),
  timezone: text("timezone"),
  kind: text("kind").$type<ActivityKind>().notNull(),
  /** A stable, normalised task id ("plan_week", "email_meeting_recap"), shared across occurrences. */
  taskKey: text("task_key"),
  label: text("label").notNull().default(""),
  toolkit: text("toolkit"),
  slug: text("slug"),
  ref: text("ref"),
  topic: text("topic"),
}, (t) => [
  index("activity_user_task_idx").on(t.clerkUserId, t.taskKey, t.at),
  index("activity_user_at_idx").on(t.clerkUserId, t.at),
]);

export type HabitTrigger =
  | { type: "time"; dows: number[]; hour: number; minute: number; tz: string }
  | { type: "after_event"; kind: ActivityKind; match: string; withinMinutes: number };
export type HabitStatus = "candidate" | "confirmed" | "paused" | "dismissed";
export type NudgeOutcome = "handled" | "skipped" | "stopped" | "automated";

/** A pattern a mate noticed, and what it offers to do when it comes round. */
export const habits = pgTable("habits", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id"),
  taskKey: text("task_key").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  /** The nudge, in the mate's voice: "You usually plan your week around now. Want me to handle it?" */
  line: text("line").notNull(),
  /** The task to run on "Handle it", written as an instruction. */
  actionPrompt: text("action_prompt").notNull(),
  trigger: jsonb("trigger").$type<HabitTrigger>().notNull(),
  /** Why we think so: how many times, and the latest dates. */
  evidence: jsonb("evidence").$type<{ count: number; weeks: number; dates: string[] }>().notNull(),
  confidence: real("confidence").notNull(),
  status: text("status").$type<HabitStatus>().notNull().default("candidate"),
  nextDueAt: timestamp("next_due_at", { withTimezone: true }),
  lastNudgedAt: timestamp("last_nudged_at", { withTimezone: true }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
  accepted: integer("accepted").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
  /** Made automatic: it's done without asking (a routine for time habits, straight after the event otherwise). */
  automatic: boolean("automatic").notNull().default(false),
  /** For a time habit made automatic, the routine that now does it. */
  routineId: uuid("routine_id"),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("habits_user_task_idx").on(t.clerkUserId, t.taskKey),
  index("habits_due_idx").on(t.status, t.nextDueAt),
]);

/** Each nudge sent, and what the user did with it. */
export const habitNudges = pgTable("habit_nudges", {
  id: uuid("id").defaultRandom().primaryKey(),
  habitId: uuid("habit_id").notNull().references(() => habits.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").notNull(),
  messageId: text("message_id").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
  outcome: text("outcome").$type<NudgeOutcome>(),
}, (t) => [index("habit_nudges_user_idx").on(t.clerkUserId, t.sentAt)]);

/** Topics someone keeps coming back to; they fade if not seen for a few weeks. */
export const interests = pgTable("interests", {
  clerkUserId: text("clerk_user_id").notNull(),
  topic: text("topic").notNull(),
  /** Recent weight; a removed topic stays at -1 so it isn't learned again. */
  weight: real("weight").notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.clerkUserId, t.topic] })]);

/** A calendar meeting with other people, briefed shortly before it starts. */
export const meetingPreps = pgTable("meeting_preps", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  eventId: text("event_id").notNull(),
  title: text("title").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  attendees: jsonb("attendees").$type<{ name: string | null; email: string }[]>().notNull(),
  meetingUrl: text("meeting_url"),
  status: text("status").$type<"scheduled" | "briefed" | "skipped">().notNull().default("scheduled"),
  chatId: text("chat_id"),
  brief: text("brief"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("meeting_preps_event_idx").on(t.clerkUserId, t.eventId),
  index("meeting_preps_due_idx").on(t.status, t.startsAt),
]);

// ---- Billing: who has which plan, and why ---------------------------------------------------------

export type GrantKind = "manual" | "grandfather" | "revenuecat";

/**
 * Every reason someone has a plan, one row per kind: set by us (manual), the existing-user grace
 * period (grandfather), or a store subscription (revenuecat). The best active one is the plan in
 * force (profiles.plan), so a subscription ending falls back to what they had, never to nothing.
 */
export const planGrants = pgTable("plan_grants", {
  clerkUserId: text("clerk_user_id").notNull(),
  kind: text("kind").$type<GrantKind>().notNull(),
  plan: text("plan").$type<PlanId>().notNull(),
  /** Null: until revoked. */
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  environment: text("environment").$type<"production" | "sandbox">(),
  productId: text("product_id"),
  store: text("store"),
  /** For store grants: when RevenueCat produced the state this came from, so older state never wins. */
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.clerkUserId, t.kind] })]);

/**
 * RevenueCat's webhook events, kept as they arrive: answered at once, then processed (and retried
 * by the dispatcher) from here, each event exactly once by its id.
 */
export const billingEvents = pgTable("billing_events", {
  id: text("id").primaryKey(),
  clerkUserId: text("clerk_user_id"),
  type: text("type").notNull(),
  environment: text("environment"),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  status: text("status").$type<"pending" | "done" | "failed">().notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  error: text("error"),
  receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
}, (t) => [index("billing_events_status_idx").on(t.status, t.receivedAt), index("billing_events_user_idx").on(t.clerkUserId)]);

/**
 * What a friend's mate may do with yours without asking you first. Anything not allowed here (and
 * every kind of request without its own switch) waits for your tap, with "Always allow" to add it.
 * - freeTimes: see when you're free, never what you're doing.
 * - messages: pass on updates ("running 10 minutes late").
 * - answers: your mate answers their questions from what it knows about you.
 */
export type FriendPermissions = { freeTimes: boolean; messages: boolean; answers: boolean };
export const DEFAULT_FRIEND_PERMISSIONS: FriendPermissions = { freeTimes: true, messages: true, answers: false };
export type FriendStatus = "active" | "removed" | "blocked";

/** One side of a friendship: what this person lets that friend's mate do. Accepting writes both sides. */
export const friends = pgTable("friends", {
  clerkUserId: text("clerk_user_id").notNull(),
  friendUserId: text("friend_user_id").notNull(),
  permissions: jsonb("permissions").$type<FriendPermissions>().notNull().default(DEFAULT_FRIEND_PERMISSIONS),
  /** What this person calls their friend ("Sammy", "Uncle Kofi"); shown to them and matched when they name the friend in chat. */
  nickname: text("nickname"),
  status: text("status").$type<FriendStatus>().notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.clerkUserId, t.friendUserId] }), index("friends_friend_idx").on(t.friendUserId)]);

/**
 * An invite to connect: a single-use link shared anywhere, or a request to one existing user found
 * by email (`toUserId`), which shows in their Friends requests.
 */
export const friendInvites = pgTable("friend_invites", {
  code: text("code").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  toUserId: text("to_user_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedBy: text("accepted_by"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  declinedAt: timestamp("declined_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("friend_invites_user_idx").on(t.clerkUserId, t.createdAt), index("friend_invites_to_idx").on(t.toUserId)]);

export type MateRequestKind = "tell" | "ask" | "find_time";
/** What a find_time request is for; times are ISO strings. */
export type MeetingDetails = { kind: string; title: string; durationMin: number; from: string; to: string; place?: string | null; timezone: string };
export type MeetingSlot = { start: string; end: string; reason: string };
export type MeetingBooking = { start: string; end: string; eventId?: string | null; link?: string | null };
/** delivered: an update that needs nothing back. waiting: on the friend's tap. held: until they accept a friend request. */
export type MateRequestStatus = "held" | "delivered" | "waiting" | "answered" | "declined" | "expired" | "cancelled";
export type MateRequestAnswer = { text: string; by: "mate" | "person" };

/**
 * A request from one person's mate to a friend's: pass on an update, ask a question. Whether it
 * goes through on its own or waits for the friend is decided in code (./mate-requests), from the
 * friend's permissions for the sender; `policy` records which it was.
 */
export const mateRequests = pgTable("mate_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  kind: text("kind").$type<MateRequestKind>().notNull(),
  /** The sender. */
  clerkUserId: text("clerk_user_id").notNull(),
  fromMateId: uuid("from_mate_id").references(() => mates.id, { onDelete: "set null" }),
  fromChatId: text("from_chat_id").references(() => chats.id, { onDelete: "set null" }),
  /** The friend; null for someone not on Mates, who answers on the web page their token opens. */
  toUserId: text("to_user_id"),
  guestName: text("guest_name"),
  guestEmail: text("guest_email"),
  /** Opens the guest page and the calendar file; unguessable. */
  token: text("token").unique(),
  /** The friend's lead mate chat, where their card lives. */
  toChatId: text("to_chat_id").references(() => chats.id, { onDelete: "set null" }),
  /** What was asked or said, in the sender's mate's words. */
  text: text("text").notNull(),
  status: text("status").$type<MateRequestStatus>().notNull(),
  policy: text("policy").$type<"allowed" | "asked">().notNull(),
  /** The friend's mate's suggested answer, shown to the friend when it waits on them. */
  draft: text("draft"),
  answer: jsonb("answer").$type<MateRequestAnswer>(),
  meeting: jsonb("meeting").$type<MeetingDetails>(),
  slots: jsonb("slots").$type<MeetingSlot[]>(),
  booked: jsonb("booked").$type<MeetingBooking>(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  answeredAt: timestamp("answered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("mate_requests_from_idx").on(t.clerkUserId, t.createdAt), index("mate_requests_to_idx").on(t.toUserId, t.createdAt)]);

export type PageStatus = "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";
/** What the user asked for and the facts the mate gathered: the brief every section is written from. */
export type PageRequest = { kind: PageKind; topic: string; audience: string | null; facts: { text: string; url: string | null }[] };

/**
 * A page a mate made: a validated document of blocks (packages/pages), drawn by our renderer in
 * the app and at pages.askorin.app/<slug> once shared. Private until the owner shares the link.
 */
export const pages = pgTable("pages", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  kind: text("kind").$type<PageKind>().notNull(),
  title: text("title").notNull(),
  /** The public link's last part; unguessable, and only served while `visibility` is "link". */
  slug: text("slug").notNull().unique(),
  visibility: text("visibility").$type<"private" | "link">().notNull().default("private"),
  request: jsonb("request").$type<PageRequest>().notNull(),
  /** Null until the outline lands; sections fill in as they're written. */
  doc: jsonb("doc").$type<PageDoc>(),
  status: text("status").$type<PageStatus>().notNull().default("queued"),
  version: integer("version").notNull().default(0),
  /** The latest change in a line ("Moved dinner to 8pm"), for readers. */
  summary: text("summary"),
  /** Sections written so far while building, out of `total`, for the live card. */
  built: integer("built").notNull().default(0),
  total: integer("total").notNull().default(0),
  costUsd: real("cost_usd").notNull().default(0),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  error: text("error"),
  sharedAt: timestamp("shared_at", { withTimezone: true }),
  /** "doc": blocks our renderer draws. "app": a live page the mate wrote itself (page-apps.ts), served sandboxed. */
  format: text("format").$type<"doc" | "app">().notNull().default("doc"),
  /** An app's page, as the mate wrote it; null for a doc. */
  html: text("html"),
  /** What an app asked to use: saved state, and which tools of which connected apps. */
  uses: jsonb("uses").$type<{ uses: AppUse[]; apps: AppAppUse[] }>(),
  /** An app's height in the chat until it reports its own. */
  height: integer("height"),
  /** What an app told the mate it shows (setContext), read into the chat's next turn. */
  context: text("context"),
  /** Whether visitors to a shared live page may ask the mate questions (metered to the owner). Off until the owner turns it on. */
  visitorAsk: boolean("visitor_ask").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("pages_user_idx").on(t.clerkUserId, t.createdAt),
  index("pages_chat_idx").on(t.chatId, t.createdAt),
]);

/** Every saved version of a page, so any change can be undone and readers see what changed. */
export const pageVersions = pgTable("page_versions", {
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  /** A doc's blocks; null for an app's version, which keeps its page in `html`. */
  doc: jsonb("doc").$type<PageDoc>(),
  html: text("html"),
  summary: text("summary"),
  /** The change that made this version; null for the first build, "undo:N" for an undo. */
  instruction: text("instruction"),
  costUsd: real("cost_usd").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.pageId, t.version] })]);

/** A live page as the mate writes it, drawn in the chat before it's done (page-drafts.ts): one row a page, gone once it's saved. */
export const pageDrafts = pgTable("page_drafts", {
  id: text("id").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  title: text("title").notNull().default(""),
  html: text("html").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("page_drafts_updated_idx").on(t.updatedAt)]);

/**
 * Data the mate saved from your apps for a live page (window.mates.data), by name: what a shared page
 * shows of your calendar or sheet, refreshed by a routine, never live access to the app itself.
 */
export const pageSnapshots = pgTable("page_snapshots", {
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  data: jsonb("data").notNull(),
  bytes: integer("bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.pageId, t.name] })]);

/** What everyone with a live page sees (window.mates.shared): JSON per key, within the same limits as state. */
export const pageShared = pgTable("page_shared", {
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  value: jsonb("value").notNull(),
  bytes: integer("bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.pageId, t.key] })]);

/** What an app saved (window.mates.state): JSON per key, at most 64 KB a value and 1 MB a page. */
export const pageState = pgTable("page_state", {
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  value: jsonb("value").notNull(),
  bytes: integer("bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.pageId, t.key] })]);

/** What the user lets mates do on a linked PC; nothing until they turn it on in the app. */
export type PcGrants = { screen?: boolean; chrome?: boolean; internet?: boolean };

/**
 * A computer of the user's own, linked through the desktop app (pc/pc-link.ts). The app makes its
 * id once and keeps it, so a reinstall or a sign-in on the same PC finds the same row.
 */
export const pcDevices = pgTable("pc_devices", {
  id: uuid("id").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  name: text("name"),
  platform: text("platform"),
  appVersion: text("app_version"),
  capabilities: jsonb("capabilities").$type<string[]>().notNull().default([]),
  grants: jsonb("grants").$type<PcGrants>().notNull().default({}),
  /** Paused from the PC, the app or the phone: mates may not use it until it's resumed. */
  paused: boolean("paused").notNull().default(false),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  /** The PC's IANA timezone, from its hello: quiet hours fall back to it when there's no phone. */
  timezone: text("timezone"),
  /** This PC's own switch for notifications (the desktop as a notification channel, pc/pc-notify.ts). */
  notify: boolean("notify").notNull().default(true),
  /** Last time the person used this PC (input in the last few minutes); while recent, the phone stays quiet. */
  activeAt: timestamp("active_at", { withTimezone: true }),
  /** SHA-256 (hex) of the device secret the app reconnects with when no page is open (pc-link.ts); null when revoked. */
  secretHash: text("secret_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("pc_devices_user_idx").on(t.clerkUserId)]);

/** What mates did on a linked PC: the method and a short note, never screenshots or typed text. */
export const pcActivity = pgTable("pc_activity", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  deviceId: uuid("device_id").references(() => pcDevices.id, { onDelete: "cascade" }),
  method: text("method"),
  detail: text("detail"),
  ok: boolean("ok"),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("pc_activity_user_idx").on(t.clerkUserId, t.at)]);
