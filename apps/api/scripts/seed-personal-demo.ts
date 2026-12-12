/** Idempotent demo data for an existing test account. Dry-run unless --apply is supplied.
 * pnpm exec tsx scripts/seed-personal-demo.ts --user <Clerk user ID> --apply
 * Does not replace existing rows, publish work, or activate schedules.
 */
import "../src/load-env.js";
import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../src/db/client.js";
import {
  chats,
  chatMessages,
  delegations,
  findings,
  groupMembers,
  mates,
  memories,
  profiles,
  routineOccurrences,
  routines,
  watchEvents,
  watches,
} from "../src/db/schema.js";
import { getEnv } from "../src/env.js";
import { routineSpecSchema } from "../src/scheduling.js";

const args = process.argv.slice(2);
const userId = args[args.indexOf("--user") + 1];
if (!args.includes("--user") || !userId?.startsWith("user_"))
  throw new Error("Usage: pnpm exec tsx scripts/seed-personal-demo.ts --user <Clerk user ID> [--apply]");
const env = getEnv();
if (!env.CLERK_SECRET_KEY.startsWith("sk_test_") || process.env.NODE_ENV === "production")
  throw new Error("Demo seeding is restricted to development with a Clerk test instance.");
const db = getDb();
const [profile] = await db
  .select({ id: profiles.clerkUserId, name: profiles.displayName })
  .from(profiles)
  .where(eq(profiles.clerkUserId, userId));
const [lead] = await db
  .select({ id: mates.id })
  .from(mates)
  .where(and(eq(mates.clerkUserId, userId), eq(mates.isDefault, true)));
if (!profile || !lead) throw new Error("Choose an existing account with a main mate. Nothing was changed.");

const id = (key: string) => {
  const bytes = createHash("sha256").update(`mates-personal-demo-v1:${userId}:${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 15) | 80;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
const now = Date.now();
const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000);
const demoMates: (typeof mates.$inferInsert)[] = [
  {
    id: id("iris"),
    name: "[Demo] Iris",
    role: "custom",
    roleDescription: "Research specialist. These are fictional demo conversations; keep them separate from the user's actual work.",
    color: "green",
    shape: "triangle",
  },
  {
    id: id("nova"),
    name: "[Demo] Nova",
    role: "custom",
    roleDescription: "Writing and presentation partner. These are fictional demo conversations, not real commitments.",
    color: "purple",
    shape: "circle",
  },
  {
    id: id("sol"),
    name: "[Demo] Sol",
    role: "custom",
    roleDescription: "Planning partner. These are fictional demo conversations, not real travel or scheduled work.",
    color: "amber",
    shape: "hexagon",
  },
].map((mate, index) => ({
  ...mate,
  clerkUserId: userId,
  isDefault: false,
  setupAt: hoursAgo(96),
  createdAt: hoursAgo(120 + index),
  updatedAt: hoursAgo(index + 1),
}));
const specialistChat = (name: string) => `mate_${id(name)}`;
const presentation = `demo_${id("presentation")}`;
const weekend = `demo_${id("weekend")}`;
const release = `demo_${id("release")}`;
const launchGroup = `demo_${id("launch-group")}`;
const studyGroup = `demo_${id("study-group")}`;
const demoChats: (typeof chats.$inferInsert)[] = [
  ...demoMates.map((mate) => ({
    id: `mate_${mate.id}`,
    clerkUserId: userId,
    title: mate.name,
    kind: "mate" as const,
    mateId: mate.id,
    createdAt: hoursAgo(120),
    updatedAt: hoursAgo(2),
  })),
  ...[
    [presentation, "[Demo] Aster presentation"],
    [weekend, "[Demo] A quiet weekend"],
    [release, "[Demo] Release checklist"],
  ].map(([chatId, title]) => ({
    id: chatId!,
    title: title!,
    clerkUserId: userId,
    kind: "legacy" as const,
    leaderMateId: lead.id,
    createdAt: hoursAgo(96),
    updatedAt: hoursAgo(6),
  })),
  ...[
    [launchGroup, "[Demo] Launch crew"],
    [studyGroup, "[Demo] Study circle"],
  ].map(([chatId, title]) => ({
    id: chatId!,
    title: title!,
    clerkUserId: userId,
    kind: "group" as const,
    leaderMateId: id("nova"),
    createdAt: hoursAgo(96),
    updatedAt: hoursAgo(1),
  })),
];
const messages: (typeof chatMessages.$inferInsert)[] = [];
function conversation(chatId: string, turns: [string, string][], age: number, speaker: string) {
  let parentId: string | null = null;
  turns.forEach(([question, answer], index) => {
    for (const [role, text] of [
      ["user", question],
      ["assistant", answer],
    ] as const) {
      const messageId = `demo_${id(`${chatId}:${index}:${role}`)}`;
      const createdAt = new Date(hoursAgo(age).getTime() + index * 120_000 + (role === "assistant" ? 30_000 : 0));
      messages.push({
        chatId,
        id: messageId,
        parentId,
        createdAt,
        message: {
          id: messageId,
          role,
          createdAt: createdAt.toISOString(),
          ...(role === "assistant" ? { metadata: { mateId: speaker } } : {}),
          content: [{ type: "text", text }],
        },
      });
      parentId = messageId;
    }
  });
}
const topics = ["opening", "audience", "problem", "evidence", "example", "trade-offs", "recommendation", "closing"];
conversation(
  presentation,
  Array.from({ length: 32 }, (_, index): [string, string] => {
    const topic = topics[index % topics.length]!;
    const round = Math.floor(index / topics.length) + 1;
    return [
      `${index === 0 ? "[Demo conversation — fictional project.] " : ""}Let’s work on the ${topic} for Aster, round ${round}. Keep it clear and conversational.`,
      `## Aster: ${topic}\n\n${round === 1 ? "Here’s a first pass." : "Here’s the revised version after rehearsal."} Lead with one concrete point, show what it means, then give the audience a moment to follow.\n\n- Explain the ${topic} in plain language.\n- Use the Friday presentation as the example.\n- Leave room for questions instead of squeezing in another slide.\n\n${index % 5 === 0 ? "> Rehearsal note: pause here and check whether the story still makes sense without the slides.\n\n" : ""}This is sample content for exploring the app, not a real task or scheduled commitment.`,
    ];
  }),
  96,
  lead.id,
);
const shortTurns: [string, string][] = [
  [
    "[Demo] Help me make this plan easier to follow.",
    "Let’s keep three things visible: what matters, what needs deciding, and what can wait. This is a fictional example.",
  ],
  [
    "Start with what needs deciding.",
    "**Two decisions**\n\n1. Keep the first version small.\n2. Agree who is reviewing it before adding more work.",
  ],
  [
    "Can you compare the options?",
    "| Option | Benefit | Trade-off |\n| --- | --- | --- |\n| Small first version | Easier to finish | Less scope |\n| Bigger first version | More complete | More coordination |\n\nI’d start small for this demo.",
  ],
  ["What would you ask a specialist?", "I’d ask for the strongest counterargument, then bring the answer back into the main conversation."],
  [
    "Give me a short checklist.",
    "- [ ] Choose the scope\n- [ ] Review the draft\n- [ ] Leave time to rehearse\n- [x] Write down the open questions",
  ],
  [
    "Leave the extra details aside for now.",
    "We can return to them later. The notes and earlier conversation are still here; no new project or schedule was created.",
  ],
  ["What’s the most important thing to remember?", "A clear next step is more useful than a long list of possible next steps."],
  [
    "Thanks. Let’s pick this up tomorrow.",
    "The conversation will be here when you return. No reminder was scheduled by this sample exchange.",
  ],
];
conversation(weekend, shortTurns, 72, lead.id);
conversation(release, shortTurns, 48, lead.id);
for (const name of ["iris", "nova", "sol"]) conversation(specialistChat(name), shortTurns.slice(0, 4), 18, id(name));
conversation(launchGroup, shortTurns.slice(0, 6), 12, id("nova"));
conversation(studyGroup, shortTurns.slice(0, 6), 8, id("iris"));
const noteData = [
  ["current", "Preparing the fictional Aster presentation for Friday.", null],
  ["current", "Waiting for feedback on a sample outline.", "nova"],
  ["current", "Comparing two weekend plans in the demo conversation.", "sol"],
  ["current", "Keeping the sample launch checklist small for this week.", null],
  ["preference", "A fictional preference for a short answer before the details.", null],
  ["preference", "A fictional preference for practical examples over jargon.", null],
  ["goals", "A sample goal to practise presenting with fewer slides.", "nova"],
  ["projects", "Aster is a fictional project used to explore conversation history.", null],
  ["work", "Sample research notes should distinguish evidence from assumptions.", "iris"],
  [
    "other",
    "A long sample note to check wrapping: keep the important decision in one place, make ownership clear, and let the rest wait until it becomes relevant. This note is fictional and can be edited or forgotten.",
    null,
  ],
] as const;
const demoNotes = noteData.map(([category, text, owner], index) => ({
  id: id(`note:${index}`),
  clerkUserId: userId,
  text: `[Demo only] ${text}`,
  category,
  importance: 1,
  source: "demo",
  mateId: owner ? id(owner) : null,
  sourceChatId: presentation,
  createdAt: hoursAgo(96),
  updatedAt: hoursAgo(index + 1),
}));
const jobs = [
  ["Choose the presentation format", "waiting", presentation, "Would you like a five-minute walkthrough or a longer rehearsal?"],
  ["Pick the weekend shortlist", "waiting", weekend, "There are two fictional options to compare in the conversation."],
  [
    "Draft the Aster outline",
    "completed",
    presentation,
    "A short opening, one example and a clear closing are ready in the sample conversation.",
  ],
  [
    "Review the release checklist",
    "completed",
    release,
    "The sample checklist separates the release steps from nice-to-have improvements.",
  ],
  [
    "Compare research options",
    "completed",
    specialistChat("iris"),
    "The fictional comparison is ready, including assumptions and trade-offs.",
  ],
  ["Rehearse the opening", "completed", specialistChat("nova"), "The demo opening is shorter and leaves space for a pause."],
  [
    "Check the sample connection",
    "failed",
    release,
    "Demo failure: the fictional connection was unavailable. No real service was contacted.",
  ],
  ["Stop the extra research", "cancelled", specialistChat("iris"), "The extra demo research was stopped before any work was started."],
] as const;
const demoRuns = jobs.map(([title, status, chatId, summary], index) => ({
  id: id(`run:${index}`),
  clerkUserId: userId,
  chatId,
  requestKey: `demo-v1:${id(`run:${index}`)}`,
  requestHash: createHash("sha256").update(title).digest("hex"),
  request: { demo: true, messages: [{ role: "user", content: `[Demo] ${title}` }] },
  assistantMessageId: `demo_${id(`run:${index}:answer`)}`,
  parentId: `demo_${id(`run:${index}:question`)}`,
  status,
  content: [{ type: "text", text: summary }],
  error: status === "failed" ? summary : null,
  createdAt: hoursAgo(index + 3),
  updatedAt: hoursAgo(index + 0.25),
}));
for (const [index, [title, , chatId, summary]] of jobs.entries()) {
  const parent = messages.filter((message) => message.chatId === chatId).at(-1)?.id ?? null;
  const questionId = `demo_${id(`run:${index}:question`)}`;
  const answerId = `demo_${id(`run:${index}:answer`)}`;
  const createdAt = hoursAgo(index + 0.25);
  messages.push(
    {
      chatId,
      id: questionId,
      parentId: parent,
      createdAt: new Date(createdAt.getTime() - 30_000),
      message: { id: questionId, role: "user", content: [{ type: "text", text: `[Demo] ${title}` }] },
    },
    {
      chatId,
      id: answerId,
      parentId: questionId,
      createdAt,
      message: { id: answerId, role: "assistant", content: [{ type: "text", text: `[Demo work example] ${summary}` }] },
    },
  );
}
const demoFindings = jobs.map(([title, , , summary], index) => ({
  delegationId: id(`run:${index}`),
  clerkUserId: userId,
  title: `[Demo] ${title}`,
  summary,
  readAt: index % 3 === 0 ? null : hoursAgo(index),
  createdAt: hoursAgo(index + 0.25),
}));
const routineNames = ["Morning focus", "Weekly review", "Presentation rehearsal", "Reading notes"];
const demoRoutines = routineNames.map((name, index) => ({
  id: id(`routine:${index}`),
  clerkUserId: userId,
  chatId: [presentation, release, specialistChat("nova"), specialistChat("iris")][index]!,
  title: `[Demo] ${name}`,
  status: index === 3 ? "draft" : "paused",
  nextRunAt: null,
  spec: routineSpecSchema.parse({
    title: `[Demo] ${name}`,
    prompt:
      "This is a fictional demo routine. Summarise the sample conversation and its open decisions. Do not contact people, use connected apps, or create further schedules.",
    frequency: index % 2 ? "weekly" : "daily",
    timezone: "Africa/Accra",
    time: index % 2 ? "17:30" : "08:00",
    weekday: index % 2 ? 5 : null,
    onceAt: null,
  }),
  createdAt: hoursAgo(96),
  updatedAt: hoursAgo(index + 2),
}));
const demoWatches = ["Presentation feedback", "Research notes", "Release checklist"].map((title, index) => ({
  id: id(`watch:${index}`),
  clerkUserId: userId,
  chatId: [presentation, specialistChat("iris"), release][index]!,
  mateId: id(index === 1 ? "iris" : "nova"),
  title: `[Demo] ${title}`,
  kind: "web" as const,
  condition: "A fictional sample changes. This watch is paused and has no external source.",
  action: "Summarise the change in this demo conversation.",
  request: "Fictional UI exploration data.",
  status: "paused" as const,
  intervalMinutes: 240,
  nextCheckAt: null,
  lastCheckedAt: hoursAgo(index + 2),
  lastNote: "Sample previous check: nothing changed. No web request was made.",
  checks: index + 2,
  queries: [],
  expiresAt: new Date(now + 30 * 86_400_000),
  createdAt: hoursAgo(96),
  updatedAt: hoursAgo(index + 1),
}));
const eventData = demoWatches.map((watch) => ({
  watchId: watch.id!,
  kind: "check" as const,
  met: false,
  note: "Fictional check history for UI exploration.",
  evidence: [],
  eventId: `demo-v1:${watch.id}`,
  at: hoursAgo(3),
}));
const memberships = [launchGroup, studyGroup].flatMap((chatId) =>
  [lead.id, id("nova"), id("iris")].map((mateId, position) => ({ chatId, mateId, position })),
);
const occurrences = [0, 1].map((index) => ({
  id: id(`occurrence:${index}`),
  routineId: id(`routine:${index}`),
  delegationId: id(`run:${index + 2}`),
  scheduledFor: hoursAgo(index + 24),
  version: 1,
}));
const summary = {
  account: profile.name,
  mode: args.includes("--apply") ? "apply" : "dry-run",
  mates: demoMates.length,
  conversations: demoChats.length,
  messages: messages.length,
  contextNotes: demoNotes.length,
  workItems: demoRuns.length,
  findings: demoFindings.length,
  routines: demoRoutines.length,
  pausedWatches: demoWatches.length,
};
console.log(JSON.stringify(summary, null, 2));
if (!args.includes("--apply")) {
  console.log("Nothing written. Add --apply to insert this account’s demo data.");
} else {
  await db.batch([
    db.insert(mates).values(demoMates).onConflictDoNothing(),
    db.insert(chats).values(demoChats).onConflictDoNothing(),
    db.insert(groupMembers).values(memberships).onConflictDoNothing(),
    db.insert(chatMessages).values(messages).onConflictDoNothing(),
    db.insert(memories).values(demoNotes).onConflictDoNothing(),
    db.insert(delegations).values(demoRuns).onConflictDoNothing(),
    db.insert(findings).values(demoFindings).onConflictDoNothing(),
    db.insert(routines).values(demoRoutines).onConflictDoNothing(),
    db.insert(routineOccurrences).values(occurrences).onConflictDoNothing(),
    db.insert(watches).values(demoWatches).onConflictDoNothing(),
    db.insert(watchEvents).values(eventData).onConflictDoNothing(),
  ]);
  const [verified] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(chatMessages)
    .where(
      inArray(
        chatMessages.chatId,
        demoChats.map((chat) => chat.id),
      ),
    );
  console.log(JSON.stringify({ seeded: true, messagesVerified: verified?.count, backgroundJobsCreated: 0 }));
}
