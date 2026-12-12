import {
  check,
  foreignKey,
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
import type { MessageReaction } from "../../../../packages/api-contract/src/message-reactions.js";
import type { CodeCheck, CodeItem, CodeNote } from "@muse-clone/code-core";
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
    memoryEnabled: boolean("memory_enabled").notNull().default(true),
    autoMemory: boolean("auto_memory").notNull().default(true),
    historyRecall: boolean("history_recall").notNull().default(true),
    bio: text("bio"),
    bioUpdatedAt: timestamp("bio_updated_at", { withTimezone: true }),
    aboutAskedAt: timestamp("about_asked_at", { withTimezone: true }),
    bioProcessedAt: timestamp("bio_processed_at", { withTimezone: true }),
    bioAttempts: integer("bio_attempts").notNull().default(0),
    bioLeaseUntil: timestamp("bio_lease_until", { withTimezone: true }),
    habitLearning: boolean("habit_learning").notNull().default(true),
    learnFromApps: boolean("learn_from_apps").notNull().default(false),
    meetingPrep: boolean("meeting_prep").notNull().default(true),
    habitsMinedAt: timestamp("habits_mined_at", { withTimezone: true }),
    prepsSyncedAt: timestamp("preps_synced_at", { withTimezone: true }),
    observerTriggers: jsonb("observer_triggers").$type<{ toolkit: string; slug: string; triggerId: string }[]>().notNull().default([]),
    plan: text("plan").$type<PlanId>(),
    planSource: text("plan_source").$type<GrantKind>(),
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
    kind: text("kind")
      .$type<"legacy" | "mate" | "group" | "routine">()
      .notNull()
      .default("legacy"),
    mateId: uuid("mate_id").references(() => mates.id, { onDelete: "cascade" }),
    leaderMateId: uuid("leader_mate_id").references(() => mates.id, { onDelete: "set null" }),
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
    index("chat_messages_latest_idx").on(table.chatId, table.createdAt),
  ],
);

export const messageReactions = pgTable("message_reactions", {
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").notNull(),
  messageId: text("message_id").notNull(),
  participantId: text("participant_id").notNull(),
  rowId: text("row_id").notNull(),
  emoji: text("emoji").$type<MessageReaction>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.clerkUserId, table.chatId, table.messageId, table.rowId, table.participantId] }),
  foreignKey({ columns: [table.chatId, table.messageId], foreignColumns: [chatMessages.chatId, chatMessages.id] }).onDelete("cascade"),
]);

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

export const watches = pgTable("watches", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  kind: text("kind").$type<"web" | "app">().notNull(),
  condition: text("condition").notNull(),
  action: text("action").notNull(),
  urgent: boolean("urgent").notNull().default(false),
  request: text("request").notNull().default(""),
  status: text("status").$type<WatchStatus>().notNull().default("active"),
  intervalMinutes: integer("interval_minutes").notNull(),
  nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  queries: jsonb("queries").$type<string[]>().notNull().default([]),
  baseline: text("baseline"),
  lastNote: text("last_note"),
  checks: integer("checks").notNull().default(0),
  firedAt: timestamp("fired_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  warnedAt: timestamp("warned_at", { withTimezone: true }),
  trigger: jsonb("trigger").$type<WatchTrigger>(),
  pendingFire: jsonb("pending_fire").$type<{ note: string; evidence: WatchEvidence[] }>(),
  timezone: text("timezone"),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("watches_due_idx").on(t.status, t.nextCheckAt),
  index("watches_owner_idx").on(t.clerkUserId, t.createdAt),
]);

export const watchEvents = pgTable("watch_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  watchId: uuid("watch_id").notNull().references(() => watches.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"setup" | "check" | "event" | "fired" | "error">().notNull(),
  met: boolean("met").notNull().default(false),
  note: text("note").notNull().default(""),
  evidence: jsonb("evidence").$type<WatchEvidence[]>().notNull().default([]),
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
  chatId: text("chat_id"),
  description: text("description"),
  contentText: text("content_text"),
  analyzedAt: timestamp("analyzed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("attachments_user_idx").on(t.clerkUserId), index("attachments_chat_idx").on(t.clerkUserId, t.chatId)]);

export const memories = pgTable("memories", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  text: text("text").notNull(),
  category: text("category").notNull().default("other"),
  importance: integer("importance").notNull().default(2),
  source: text("source").notNull().default("explicit"),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  sourceChatId: text("source_chat_id"),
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

export const recallEntries = pgTable("recall_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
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

export const reminders = pgTable("reminders", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id"),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  remindAt: timestamp("remind_at", { withTimezone: true }).notNull(),
  status: text("status").$type<"pending" | "sending" | "sent" | "cancelled" | "failed">().notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("reminders_due_idx").on(t.status, t.remindAt), index("reminders_user_idx").on(t.clerkUserId, t.remindAt)]);

export const undoActions = pgTable("undo_actions", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  sessionId: text("session_id").notNull(),
  toolSlug: text("tool_slug").notNull(),
  arguments: jsonb("arguments").$type<Record<string, unknown>>().notNull(),
  status: text("status").$type<"available" | "done" | "failed">().notNull().default("available"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("undo_user_idx").on(t.clerkUserId)]);

export const actionGrants = pgTable("action_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  category: text("category").notNull(),
  toolkit: text("toolkit").notNull(),
  target: text("target").notNull().default(""),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("action_grants_unique_idx").on(t.clerkUserId, t.category, t.toolkit, t.target)]);

export const mates = pgTable("mates", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("companion"),
  roleDescription: text("role_description").notNull().default(""),
  color: text("color").notNull().default("amber"),
  shape: text("shape").notNull().default("hexagon"),
  isDefault: boolean("is_default").notNull().default(false),
  setupAt: timestamp("setup_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("mates_user_name_idx").on(t.clerkUserId, sql`lower(${t.name})`),
  uniqueIndex("mates_user_default_idx").on(t.clerkUserId).where(sql`${t.isDefault}`),
]);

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

export const chatCollaborators = pgTable("chat_collaborators", {
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  mateId: uuid("mate_id").notNull().references(() => mates.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
  removedAt: timestamp("removed_at", { withTimezone: true }),
}, (t) => [primaryKey({ columns: [t.chatId, t.mateId] }), index("chat_collaborators_mate_idx").on(t.mateId)]);

export const missions = pgTable("missions", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  goal: text("goal").notNull(),
  status: text("status").$type<"running" | "needs_input" | "paused" | "done" | "stopped">().notNull().default("running"),
  round: integer("round").notNull().default(0),
  idleRounds: integer("idle_rounds").notNull().default(0),
  question: text("question"),
  summary: text("summary"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("missions_user_idx").on(t.clerkUserId, t.updatedAt),
  uniqueIndex("missions_live_chat_idx").on(t.chatId).where(sql`status IN ('running','needs_input','paused')`),
]);

export const missionNotes = pgTable("mission_notes", {
  id: uuid("id").defaultRandom().primaryKey(),
  missionId: uuid("mission_id").notNull().references(() => missions.id, { onDelete: "cascade" }),
  authorMateId: uuid("author_mate_id").references(() => mates.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  content: text("content").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("mission_notes_title_idx").on(t.missionId, sql`lower(${t.title})`)]);

export type MeetingInfo = {
  url: string;
  botId?: string;
  botStatus?: string;
  userName?: string;
  timezone?: string;
  slack?: { teamId: string; channelId: string; threadTs: string };
  pageKey?: string;
  presentation?: { deckId: string; slide: number; mode: "screenshare" | "tile"; version: number; startedAt: string } | null;
};

export const calls = pgTable("calls", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  leadMateId: uuid("lead_mate_id").references(() => mates.id, { onDelete: "set null" }),
  mateIds: jsonb("mate_ids").$type<string[]>().notNull().default([]),
  roomName: text("room_name").notNull(),
  kind: text("kind").$type<"call" | "meeting">().notNull().default("call"),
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

export const missionTasks = pgTable("mission_tasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  missionId: uuid("mission_id").notNull().references(() => missions.id, { onDelete: "cascade" }),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  objective: text("objective").notNull(),
  doneWhen: text("done_when").notNull().default(""),
  dependsOn: jsonb("depends_on").$type<string[]>().notNull().default([]),
  status: text("status").$type<"queued" | "working" | "review" | "done" | "failed" | "waiting" | "cancelled">().notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  revisions: integer("revisions").notNull().default(0),
  feedback: text("feedback"),
  agentRunId: uuid("agent_run_id"),
  position: integer("position").notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("mission_tasks_mission_idx").on(t.missionId, t.position), index("mission_tasks_run_idx").on(t.agentRunId)]);

export const githubInstallations = pgTable("github_installations", {
  installationId: bigint("installation_id", { mode: "number" }).primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  accountLogin: text("account_login").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("github_installations_user_idx").on(t.clerkUserId)]);

export type CodeRunStatus = "queued" | "cloning" | "coding" | "checking" | "pushing" | "done" | "failed" | "cancelled";
export type { CodeCheck, CodeNote };
export type CodeActivity = { at: string; text: string };

export type CodeProjectSource = "template" | "blank";

/**
 * Something a mate codes in that isn't one of your GitHub repos: a project started from a template
 * (T3 Code's projects, `t3_project_create`). In the cloud its files live on a Modal volume of its own.
 */
export const codeProjects = pgTable("code_projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  name: text("name").notNull(),
  /** Folder and package name, from the name (T3 Code's `folderWords`). */
  slug: text("slug").notNull(),
  /** A template id from @muse-clone/code-templates; "blank" is T3 Code's README-and-icon start. */
  template: text("template").notNull(),
  /** Laid down by the first run, which needs a computer anyway. */
  scaffolded: boolean("scaffolded").notNull().default(false),
  /**
   * A folder on one of your computers (T3 Code's project with a `workspaceRoot`): its runs happen
   * there, in the folder itself. Null for a project in the cloud. Only that computer knows the path.
   */
  deviceId: uuid("device_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("code_projects_user_idx").on(t.clerkUserId, t.updatedAt)]);

export type CodePreviewStatus = "starting" | "live" | "stopped" | "failed";

/**
 * A project's app, running in a sandbox of its own so you can open it (T3 Code runs a project
 * script beside the thread). Ends when you stop it or at its time limit; its minutes are billed then.
 */
export const codePreviews = pgTable("code_previews", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  projectId: uuid("project_id").notNull().references(() => codeProjects.id, { onDelete: "cascade" }),
  status: text("status").$type<CodePreviewStatus>().notNull().default("starting"),
  sandboxId: text("sandbox_id"),
  /** The sandbox's public address; opened only with the preview's ticket. */
  url: text("url"),
  /** The project script that runs the app (`.mates/project.json`). */
  script: text("script"),
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  stoppedAt: timestamp("stopped_at", { withTimezone: true }),
}, (t) => [
  index("code_previews_user_idx").on(t.clerkUserId, t.startedAt),
  // One running app per project: opening it again reuses it.
  uniqueIndex("code_previews_active_project_idx").on(t.projectId).where(sql`status IN ('starting','live')`),
]);

export const codeRuns = pgTable("code_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  messageId: text("message_id"),
  /** The GitHub App installation; null for a project run. */
  installationId: bigint("installation_id", { mode: "number" }),
  /** What the run works in, as people read it: "owner/name" for a repo, the name for a project. */
  repo: text("repo").notNull(),
  projectId: uuid("project_id").references(() => codeProjects.id, { onDelete: "cascade" }),
  /** The computer the run happens on, when it's yours rather than the cloud (docs/desktop/coding.md, PR 4). */
  deviceId: uuid("device_id"),
  /** A cloud project run's commits before and after it, so it can be undone (code-undo.ts). */
  startCommit: text("start_commit"),
  endCommit: text("end_commit"),
  /** When the run's changes were undone; it can't be undone twice. */
  undoneAt: timestamp("undone_at", { withTimezone: true }),
  /** How much the coder may do without asking (T3 Code's runtime modes); full access by default, as there. */
  permissionMode: text("permission_mode").$type<"supervised" | "auto-accept-edits" | "full-access">().notNull().default("full-access"),
  baseBranch: text("base_branch").notNull(),
  branch: text("branch").notNull(),
  task: text("task").notNull(),
  status: text("status").$type<CodeRunStatus>().notNull().default("queued"),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  checks: jsonb("checks").$type<CodeCheck[]>().notNull().default([]),
  activity: jsonb("activity").$type<CodeActivity[]>().notNull().default([]),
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

  runKeyHash: text("run_key_hash"),
  draft: boolean("draft").notNull().default(false),
  installFailed: boolean("install_failed").notNull().default(false),
  notes: jsonb("notes").$type<CodeNote[]>().notNull().default([]),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("code_runs_user_idx").on(t.clerkUserId, t.createdAt),
  uniqueIndex("code_runs_active_branch_idx").on(t.repo, t.branch).where(sql`project_id IS NULL AND status IN ('queued','cloning','coding','checking','pushing')`),
  // A project's files are one checkout: one run at a time.
  uniqueIndex("code_runs_active_project_idx").on(t.projectId).where(sql`project_id IS NOT NULL AND status IN ('queued','cloning','coding','checking','pushing')`),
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

/**
 * A run's Live Activity on someone's iPhone: the push token the phone gave for it, so the server
 * can move its ring and words while the phone is locked (docs.expo.dev widgets, "Remote updates").
 */
export const codeRunActivities = pgTable("code_run_activities", {
  runId: uuid("run_id").notNull().references(() => codeRuns.id, { onDelete: "cascade" }),
  /** ActivityKit's id for the activity, from the phone. */
  activityId: text("activity_id").notNull(),
  clerkUserId: text("clerk_user_id").notNull(),
  token: text("token").notNull(),
  /** Which APNs answered for this token: a dev build's is the sandbox. Null until one has. */
  apnsEnvironment: text("apns_environment").$type<"production" | "development">(),
  /** What was last sent, to push only when something a person would notice has changed. */
  lastTone: text("last_tone"),
  lastText: text("last_text"),
  lastPushedAt: timestamp("last_pushed_at", { withTimezone: true }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.runId, t.activityId] })]);

/**
 * A cloud project's files as of its last finished run (or undo): the list, and a zip of the source
 * (no node_modules, build output or .git), so people can browse and download it without a computer
 * being started. One per project, replaced each time (apps/api code-files.ts).
 */
export const codeProjectSnapshots = pgTable("code_project_snapshots", {
  projectId: uuid("project_id").primaryKey().references(() => codeProjects.id, { onDelete: "cascade" }),
  /** The run that left the files like this; null when taken on request. */
  runId: uuid("run_id"),
  commit: text("commit"),
  files: jsonb("files").$type<{ path: string; size: number }[]>().notNull(),
  /** Null when the zip was too big to keep: the list still is. */
  archive: bytea("archive"),
  archiveBytes: integer("archive_bytes").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type CodeSiteStatus = "publishing" | "live" | "failed" | "unpublished";
export type CodeSitePublishStatus = "building" | "live" | "failed";

/**
 * A cloud project's published site (code-sites.ts): its own Vercel project, at `<name>.askorin.app`.
 * The name stays the project's after it's unpublished, so publishing again gets it back.
 */
export const codeSites = pgTable("code_sites", {
  projectId: uuid("project_id").primaryKey().references(() => codeProjects.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  /** The address's first part, chosen when it was first published. */
  name: text("name").notNull(),
  vercelProjectId: text("vercel_project_id"),
  status: text("status").$type<CodeSiteStatus>().notNull(),
  /** Where it's live; null until the first publish is. */
  url: text("url"),
  liveDeploymentId: text("live_deployment_id"),
  publishedRunId: uuid("published_run_id"),
  publishedCommit: text("published_commit"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  /** Your own address for it, e.g. bakerygh.com, once it's added. */
  customDomain: text("custom_domain"),
  domainVerified: boolean("domain_verified").notNull().default(false),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("code_sites_name_idx").on(t.name)]);

/** Each time a site was published: what went live, from which run, and how it went. */
export const codeSitePublishes = pgTable("code_site_publishes", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id").notNull().references(() => codeProjects.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  runId: uuid("run_id"),
  commit: text("commit"),
  /** The chat that asked for it (the mate's tool), told there when it's live or failed. */
  chatId: text("chat_id"),
  deploymentId: text("deployment_id"),
  status: text("status").$type<CodeSitePublishStatus>().notNull(),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  readyAt: timestamp("ready_at", { withTimezone: true }),
}, (t) => [index("code_site_publishes_project_idx").on(t.projectId, t.createdAt), index("code_site_publishes_user_idx").on(t.clerkUserId, t.createdAt)]);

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

export const computers = pgTable("computers", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull().unique(),
  provider: text("provider").notNull().default("e2b"),
  providerId: text("provider_id"),
  snapshot: text("snapshot"),
  state: text("state").$type<ComputerState>().notNull().default("off"),
  onSince: timestamp("on_since", { withTimezone: true }),
  chargedUntil: timestamp("charged_until", { withTimezone: true }),
  lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
  lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
  controller: text("controller").$type<"mate" | "user">().notNull().default("mate"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const computerGoals = pgTable("computer_goals", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  computerId: uuid("computer_id").notNull().references(() => computers.id, { onDelete: "cascade" }),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  goal: text("goal").notNull(),
  place: text("place").$type<ComputerPlace>().notNull().default("cloud"),
  status: text("status").$type<ComputerGoalStatus>().notNull().default("queued"),
  waitingFor: text("waiting_for").$type<ComputerWaitingFor>(),
  question: text("question"),
  reply: text("reply"),
  approvals: jsonb("approvals").$type<string[]>().notNull().default([]),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  steps: jsonb("steps").$type<ComputerStep[]>().notNull().default([]),
  summary: text("summary"),
  evidence: jsonb("evidence").$type<ComputerEvidence[]>().notNull().default([]),
  files: jsonb("files").$type<{ name: string; size: number; id?: string; contentType?: string; skipped?: "too_big" | "type" | "limit" }[]>().notNull().default([]),
  recordingPath: text("recording_path"),
  model: text("model"),
  costUsd: real("cost_usd"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("computer_goals_user_idx").on(t.clerkUserId, t.createdAt),
  uniqueIndex("computer_goals_active_idx").on(t.computerId).where(sql`status IN ('running','waiting')`),
]);

export type DeckStatus = "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";

export const decks = pgTable("decks", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  request: jsonb("request").$type<DeckRequest>().notNull(),
  status: text("status").$type<DeckStatus>().notNull().default("queued"),
  theme: jsonb("theme").$type<ThemeInput>().notNull(),
  meta: jsonb("meta").$type<DeckMeta>().notNull().default({ wordmark: null, event: null, presenter: null }),
  slides: jsonb("slides").$type<Slide[]>().notNull().default([]),
  sources: jsonb("sources").$type<Source[]>().notNull().default([]),
  version: integer("version").notNull().default(0),
  built: integer("built").notNull().default(0),
  total: integer("total").notNull().default(0),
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

export const deckVersions = pgTable("deck_versions", {
  deckId: uuid("deck_id").notNull().references(() => decks.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  title: text("title").notNull(),
  theme: jsonb("theme").$type<ThemeInput>().notNull(),
  slides: jsonb("slides").$type<Slide[]>().notNull(),
  instruction: text("instruction"),
  costUsd: real("cost_usd").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.deckId, t.version] })]);

export const siteVisits = pgTable("site_visits", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  path: text("path").notNull(),
  referrer: text("referrer"),
  device: text("device").$type<"mobile" | "tablet" | "desktop">().notNull(),
  visitor: text("visitor").notNull(),
}, (t) => [index("site_visits_at_idx").on(t.at)]);

export const waitlist = pgTable("waitlist", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  email: text("email").notNull().unique(),
  referrer: text("referrer"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const slackInstalls = pgTable("slack_installs", {
  teamId: text("team_id").primaryKey(),
  teamName: text("team_name").notNull(),
  botUserId: text("bot_user_id").notNull(),
  botTokenEnc: text("bot_token_enc").notNull(),
  installedBy: text("installed_by").notNull(),
  installedAt: timestamp("installed_at", { withTimezone: true }).defaultNow().notNull(),
});

export const slackLinks = pgTable("slack_links", {
  teamId: text("team_id").notNull().references(() => slackInstalls.teamId, { onDelete: "cascade" }),
  slackUserId: text("slack_user_id").notNull(),
  clerkUserId: text("clerk_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.teamId, t.slackUserId] }), index("slack_links_user_idx").on(t.clerkUserId)]);

export const slackRuns = pgTable("slack_runs", {
  delegationId: uuid("delegation_id").primaryKey().references(() => delegations.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull().references(() => slackInstalls.teamId, { onDelete: "cascade" }),
  channelId: text("channel_id").notNull(),
  threadTs: text("thread_ts").notNull(),
  statusTs: text("status_ts"),
  mateId: uuid("mate_id").notNull(),
  clerkUserId: text("clerk_user_id").notNull(),
  slackUserId: text("slack_user_id").notNull(),
  askTs: text("ask_ts"),
  attempts: integer("attempts").notNull().default(0),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  deliveredStatus: text("delivered_status"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("slack_runs_pending_idx").on(t.deliveredAt), index("slack_runs_thread_idx").on(t.teamId, t.channelId, t.threadTs)]);

export const slackQueue = pgTable("slack_queue", {
  id: uuid("id").primaryKey().defaultRandom(),
  teamId: text("team_id").notNull().references(() => slackInstalls.teamId, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id").notNull(),
  ask: jsonb("ask").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("slack_queue_mate_idx").on(t.mateId, t.createdAt)]);

export const textLinks = pgTable("text_links", {
  handle: text("handle").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id"),
  linkedAt: timestamp("linked_at", { withTimezone: true }).defaultNow().notNull(),
  optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
  lastMateId: uuid("last_mate_id"),
  lastMateAt: timestamp("last_mate_at", { withTimezone: true }),
  cardSharedAt: timestamp("card_shared_at", { withTimezone: true }),
  nudgesUnanswered: integer("nudges_unanswered").default(0).notNull(),
  lastNudgeAt: timestamp("last_nudge_at", { withTimezone: true }),
  nudgeDay: text("nudge_day"),
  nudgesToday: integer("nudges_today").default(0).notNull(),
}, (t) => [index("text_links_user_idx").on(t.clerkUserId)]);

export const textLinkCodes = pgTable("text_link_codes", {
  code: text("code").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("text_link_codes_user_idx").on(t.clerkUserId)]);

export const textNotices = pgTable("text_notices", {
  handle: text("handle").notNull(),
  kind: text("kind").$type<"unlinked" | "plan">().notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.handle, t.kind] })]);

export const textEvents = pgTable("text_events", {
  id: text("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const textRuns = pgTable("text_runs", {
  delegationId: uuid("delegation_id").primaryKey().references(() => delegations.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  handle: text("handle").notNull(),
  chatId: text("chat_id").notNull(),
  mateId: uuid("mate_id").notNull(),
  messageId: text("message_id").notNull(),
  attempts: integer("attempts").notNull().default(0),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  deliveredStatus: text("delivered_status"),
  voice: boolean("voice").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("text_runs_pending_idx").on(t.deliveredAt)]);

export const textQueue = pgTable("text_queue", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id").notNull(),
  ask: jsonb("ask").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("text_queue_mate_idx").on(t.mateId, t.createdAt)]);

export const textLines = pgTable("text_lines", {
  phoneNumber: text("phone_number").primaryKey(),
  state: text("state").notNull(),
  reasonCodes: jsonb("reason_codes").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const usageEvents = pgTable("usage_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  source: text("source").$type<UsageSource>().notNull(),
  provider: text("provider").$type<UsageProvider>().notNull(),
  model: text("model").notNull().default(""),
  plan: text("plan").$type<PlanId>().notNull(),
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

export const usageWindows = pgTable("usage_windows", {
  clerkUserId: text("clerk_user_id").notNull(),
  kind: text("kind").$type<"5h" | "week">().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  resetsAt: timestamp("resets_at", { withTimezone: true }).notNull(),
  spentMicros: bigint("spent_micros", { mode: "number" }).notNull().default(0),
}, (t) => [primaryKey({ columns: [t.clerkUserId, t.kind] })]);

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

export const planPeriods = pgTable("plan_periods", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  plan: text("plan").$type<PlanId>().notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  grossMicros: bigint("gross_micros", { mode: "number" }).notNull(),
  storeFeeMicros: bigint("store_fee_micros", { mode: "number" }).notNull().default(0),
  source: text("source").$type<"manual" | "revenuecat">().notNull().default("manual"),
  externalId: text("external_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("plan_periods_user_idx").on(t.clerkUserId, t.startsAt), index("plan_periods_starts_idx").on(t.startsAt)]);

export const fixedCosts = pgTable("fixed_costs", {
  id: uuid("id").defaultRandom().primaryKey(),
  month: text("month").notNull(),
  vendor: text("vendor").notNull(),
  amountMicros: bigint("amount_micros", { mode: "number" }).notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("fixed_costs_month_vendor_idx").on(t.month, t.vendor)]);


export type ActivityKind = "ask" | "app_action" | "app_event" | "call" | "meeting" | "read";

export const activityEvents = pgTable("activity_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id"),
  chatId: text("chat_id"),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  localDow: integer("local_dow").notNull(),
  localHour: integer("local_hour").notNull(),
  localMinute: integer("local_minute").notNull().default(0),
  timezone: text("timezone"),
  kind: text("kind").$type<ActivityKind>().notNull(),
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

export const habits = pgTable("habits", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  mateId: uuid("mate_id"),
  taskKey: text("task_key").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  line: text("line").notNull(),
  actionPrompt: text("action_prompt").notNull(),
  trigger: jsonb("trigger").$type<HabitTrigger>().notNull(),
  evidence: jsonb("evidence").$type<{ count: number; weeks: number; dates: string[] }>().notNull(),
  confidence: real("confidence").notNull(),
  status: text("status").$type<HabitStatus>().notNull().default("candidate"),
  nextDueAt: timestamp("next_due_at", { withTimezone: true }),
  lastNudgedAt: timestamp("last_nudged_at", { withTimezone: true }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
  accepted: integer("accepted").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
  automatic: boolean("automatic").notNull().default(false),
  routineId: uuid("routine_id"),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("habits_user_task_idx").on(t.clerkUserId, t.taskKey),
  index("habits_due_idx").on(t.status, t.nextDueAt),
]);

export const habitNudges = pgTable("habit_nudges", {
  id: uuid("id").defaultRandom().primaryKey(),
  habitId: uuid("habit_id").notNull().references(() => habits.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").notNull(),
  messageId: text("message_id").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
  outcome: text("outcome").$type<NudgeOutcome>(),
}, (t) => [index("habit_nudges_user_idx").on(t.clerkUserId, t.sentAt)]);

export const interests = pgTable("interests", {
  clerkUserId: text("clerk_user_id").notNull(),
  topic: text("topic").notNull(),
  weight: real("weight").notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.clerkUserId, t.topic] })]);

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


export type GrantKind = "manual" | "grandfather" | "revenuecat";

export const planGrants = pgTable("plan_grants", {
  clerkUserId: text("clerk_user_id").notNull(),
  kind: text("kind").$type<GrantKind>().notNull(),
  plan: text("plan").$type<PlanId>().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  environment: text("environment").$type<"production" | "sandbox">(),
  productId: text("product_id"),
  store: text("store"),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.clerkUserId, t.kind] })]);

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

export type FriendPermissions = { freeTimes: boolean; messages: boolean; answers: boolean };
export const DEFAULT_FRIEND_PERMISSIONS: FriendPermissions = { freeTimes: true, messages: true, answers: false };
export type FriendStatus = "active" | "removed" | "blocked";

export const friends = pgTable("friends", {
  clerkUserId: text("clerk_user_id").notNull(),
  friendUserId: text("friend_user_id").notNull(),
  permissions: jsonb("permissions").$type<FriendPermissions>().notNull().default(DEFAULT_FRIEND_PERMISSIONS),
  nickname: text("nickname"),
  status: text("status").$type<FriendStatus>().notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.clerkUserId, t.friendUserId] }), index("friends_friend_idx").on(t.friendUserId)]);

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
export type MeetingDetails = { kind: string; title: string; durationMin: number; from: string; to: string; place?: string | null; timezone: string };
export type MeetingSlot = { start: string; end: string; reason: string };
export type MeetingBooking = { start: string; end: string; eventId?: string | null; link?: string | null };
export type MateRequestStatus = "held" | "delivered" | "waiting" | "answered" | "declined" | "expired" | "cancelled";
export type MateRequestAnswer = { text: string; by: "mate" | "person" };

export const mateRequests = pgTable("mate_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  kind: text("kind").$type<MateRequestKind>().notNull(),
  clerkUserId: text("clerk_user_id").notNull(),
  fromMateId: uuid("from_mate_id").references(() => mates.id, { onDelete: "set null" }),
  fromChatId: text("from_chat_id").references(() => chats.id, { onDelete: "set null" }),
  toUserId: text("to_user_id"),
  guestName: text("guest_name"),
  guestEmail: text("guest_email"),
  token: text("token").unique(),
  toChatId: text("to_chat_id").references(() => chats.id, { onDelete: "set null" }),
  text: text("text").notNull(),
  status: text("status").$type<MateRequestStatus>().notNull(),
  policy: text("policy").$type<"allowed" | "asked">().notNull(),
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
export type PageRequest = { kind: PageKind; topic: string; audience: string | null; facts: { text: string; url: string | null }[] };

export const pages = pgTable("pages", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }),
  mateId: uuid("mate_id").references(() => mates.id, { onDelete: "set null" }),
  kind: text("kind").$type<PageKind>().notNull(),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  visibility: text("visibility").$type<"private" | "link">().notNull().default("private"),
  request: jsonb("request").$type<PageRequest>().notNull(),
  doc: jsonb("doc").$type<PageDoc>(),
  status: text("status").$type<PageStatus>().notNull().default("queued"),
  version: integer("version").notNull().default(0),
  summary: text("summary"),
  built: integer("built").notNull().default(0),
  total: integer("total").notNull().default(0),
  costUsd: real("cost_usd").notNull().default(0),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  error: text("error"),
  sharedAt: timestamp("shared_at", { withTimezone: true }),
  format: text("format").$type<"doc" | "app">().notNull().default("doc"),
  html: text("html"),
  uses: jsonb("uses").$type<{ uses: AppUse[]; apps: AppAppUse[] }>(),
  height: integer("height"),
  context: text("context"),
  visitorAsk: boolean("visitor_ask").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("pages_user_idx").on(t.clerkUserId, t.createdAt),
  index("pages_chat_idx").on(t.chatId, t.createdAt),
]);

export const pageVersions = pgTable("page_versions", {
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  doc: jsonb("doc").$type<PageDoc>(),
  html: text("html"),
  summary: text("summary"),
  instruction: text("instruction"),
  costUsd: real("cost_usd").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.pageId, t.version] })]);

export const pageDrafts = pgTable("page_drafts", {
  id: text("id").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  title: text("title").notNull().default(""),
  html: text("html").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("page_drafts_updated_idx").on(t.updatedAt)]);

export const pageSnapshots = pgTable("page_snapshots", {
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  data: jsonb("data").notNull(),
  bytes: integer("bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.pageId, t.name] })]);

export const pageShared = pgTable("page_shared", {
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  value: jsonb("value").notNull(),
  bytes: integer("bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.pageId, t.key] })]);

export const pageState = pgTable("page_state", {
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  value: jsonb("value").notNull(),
  bytes: integer("bytes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.pageId, t.key] })]);

export type PcGrants = { screen?: boolean; chrome?: boolean; internet?: boolean };

export const pcDevices = pgTable("pc_devices", {
  id: uuid("id").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  name: text("name"),
  platform: text("platform"),
  appVersion: text("app_version"),
  capabilities: jsonb("capabilities").$type<string[]>().notNull().default([]),
  grants: jsonb("grants").$type<PcGrants>().notNull().default({}),
  paused: boolean("paused").notNull().default(false),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  timezone: text("timezone"),
  notify: boolean("notify").notNull().default(true),
  activeAt: timestamp("active_at", { withTimezone: true }),
  secretHash: text("secret_hash"),
  /** GitHub repos ("owner/name") you've linked to a folder on this computer, so mates code there. */
  codeRepos: jsonb("code_repos").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("pc_devices_user_idx").on(t.clerkUserId)]);

export const pcActivity = pgTable("pc_activity", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  deviceId: uuid("device_id").references(() => pcDevices.id, { onDelete: "cascade" }),
  method: text("method"),
  detail: text("detail"),
  ok: boolean("ok"),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("pc_activity_user_idx").on(t.clerkUserId, t.at)]);
