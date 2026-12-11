import { z } from "zod";
import type { WorkflowCard } from "./integrations.js";
import { gradientOf, type PersonaMate } from "./mates.js";
import { CHAT_MODEL } from "./models.js";
import { bestMate } from "./workboard.js";
import { meterOpenRouter, type MeterContext, type OpenRouterUsage } from "./usage/openrouter.js";

export type Assignment = { mateId: string; task: string };
export type GroupTurnPlan = { handoff: string; assignments: Assignment[] };
const MAX_ASSIGNED = 3;

const CHIEF = /(?:^|\s)@chief of staff\b/i;

export function directCollaborationPlan(text: string, primaryId: string, owned: PersonaMate[]) {
  const chief = CHIEF.test(text);
  const mentioned = parseMentions(text, owned).filter((mate) => mate.id !== primaryId).slice(0, MAX_ASSIGNED);
  if (!chief && !mentioned.length) return null;
  return { chief, mentioned };
}

export function directCollaborationRoster(input: {
  resume: boolean;
  hasGroupQueue: boolean;
  leader: PersonaMate;
  attached: PersonaMate[];
  plan: { mentioned: PersonaMate[] } | null;
}): PersonaMate[] | null {
  if (input.resume) return input.hasGroupQueue ? input.attached : null;
  if (!input.plan) return null;
  const byId = new Map<string, PersonaMate>([[input.leader.id, input.leader]]);
  for (const mate of [...input.attached, ...input.plan.mentioned]) byId.set(mate.id, mate);
  return [...byId.values()];
}

export function collaborationAssignments(mentioned: PersonaMate[], leaderId: string): GroupTurnPlan {
  const assignments = mentioned.slice(0, MAX_ASSIGNED).map((mate) => ({ mateId: mate.id, task: "" }));
  if (assignments.length >= 2 && !assignments.some((assignment) => assignment.mateId === leaderId)) {
    assignments.push({ mateId: leaderId, task: "Combine their answers into one short takeaway" });
  }
  return { handoff: "", assignments };
}

export function isComparisonRequest(text: string, mentioned: readonly PersonaMate[]) {
  if (mentioned.length < 2) return false;
  let visible = visibleMentionText(text);
  for (const mate of [...mentioned].sort((a, b) => b.name.length - a.name.length)) {
    const name = mate.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    visible = visible.replace(new RegExp(`@${name}(?=$|[\\s,?.!;:])`, "gi"), "@mate");
  }
  if (!/@mate(?:\s*(?:,|and|&)\s*|\s+)@mate/i.test(visible)) return false;
  const withoutUrlQueries = visible.replace(/https?:\/\/\S+/gi, (url) => url.replace(/\?[^?\s]+/g, ""));
  if ((withoutUrlQueries.match(/\?/g) ?? []).length > 1) return false;
  return /\?|\bask\b.*\b(?:if|whether|what|which|should|would|do|does|is|are)\b|\b(?:compare|recommend|suggest|advise|opinion|thoughts|whether)\b/i.test(visible);
}

export function stripSpeakerPrefix(text: string, others: string[]) {
  if (!others.length) return text;
  const names = others.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return text.replace(new RegExp(String.raw`^\s*(?:\*\*)?(?:${names})(?:\*\*)?\s*:(?:\*\*)?\s*`, "i"), "");
}

const MENTION_ID = String.raw`@([^\n{}]{1,80}?)\{([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\}`;

export function visibleMentionText(text: string) {
  return text.replace(new RegExp(MENTION_ID, "gi"), "@$1");
}

export function withQueuedSpeakers(roster: PersonaMate[], queuedIds: string[], owned: PersonaMate[]) {
  const byId = new Map(roster.map((mate) => [mate.id, mate]));
  for (const id of queuedIds) {
    if (byId.has(id)) continue;
    const mate = owned.find((item) => item.id === id);
    if (mate) byId.set(id, mate);
  }
  return [...byId.values()];
}

export function queuedSpeaker(roster: readonly PersonaMate[], mateId: string) {
  return roster.find((mate) => mate.id === mateId) ?? null;
}

export function parseMentions(text: string, members: PersonaMate[]) {
  const found: { mate: PersonaMate; at: number }[] = [];
  const occupied: { start: number; end: number }[] = [];
  for (const match of text.matchAll(new RegExp(MENTION_ID, "gi"))) {
    const start = match.index ?? 0;
    occupied.push({ start, end: start + match[0].length });
    const mate = members.find((item) => item.id.toLowerCase() === match[2]!.toLowerCase());
    if (mate && !found.some((item) => item.mate.id === mate.id)) found.push({ mate, at: start });
  }
  const lower = text.toLowerCase();
  for (const mate of [...members].sort((a, b) => b.name.length - a.name.length)) {
      const tag = `@${mate.name.toLowerCase()}`;
      let at = lower.indexOf(tag);
      while (at >= 0) {
        const next = lower[at + tag.length];
        const insideId = occupied.some((span) => at >= span.start && at < span.end);
        const taken = found.some((f) => at >= f.at && at < f.at + f.mate.name.length + 1);
        if (!insideId && !taken && (next === undefined || !/[\p{L}\p{N}]/u.test(next))) {
        if (!found.some((f) => f.mate.id === mate.id)) found.push({ mate, at });
        break;
      }
      at = lower.indexOf(tag, at + 1);
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.mate);
}

const planSchema = z.object({
  needs_work: z.boolean().default(false),
  handoff: z.string(),
  assignments: z.array(z.object({ mate_id: z.string(), task: z.string() })).min(1).max(MAX_ASSIGNED),
});

export function normalisePlan(raw: z.input<typeof planSchema>, members: PersonaMate[], leaderId: string, fallbackTask: string): GroupTurnPlan {
  const ids = new Set(members.map((m) => m.id));
  const hasTeam = members.some((m) => m.id !== leaderId);
  const seen = new Set<string>();
  let assignments = raw.assignments
    .filter((a) => ids.has(a.mate_id) && !seen.has(a.mate_id) && seen.add(a.mate_id))
    .slice(0, MAX_ASSIGNED)
    .map((a) => ({ mateId: a.mate_id, task: a.task.trim().slice(0, 400) }));
  if (raw.needs_work && hasTeam) {
    assignments = assignments.filter((a) => a.mateId !== leaderId);
    if (!assignments.length) assignments = [{ mateId: bestMate(fallbackTask, members, leaderId, new Map()), task: fallbackTask.slice(0, 400) }];
  }
  if (!assignments.length) return { handoff: "", assignments: [{ mateId: leaderId, task: fallbackTask }] };
  const handsOff = assignments.some((a) => a.mateId !== leaderId);
  return { handoff: handsOff ? raw.handoff.trim().slice(0, 300) : "", assignments };
}

export async function planGroupTurn(input: { members: PersonaMate[]; leaderId: string; turns: { role: string; content: string }[]; meter?: MeterContext }): Promise<GroupTurnPlan> {
  const leader = input.members.find((m) => m.id === input.leaderId) ?? input.members[0]!;
  const latest = input.turns.at(-1)?.content ?? "";
  const roster = input.members.map((m) => `- ${m.id}: ${m.name} — ${m.roleDescription || m.role}`).join("\n");
  const recent = input.turns.slice(-6).map((t) => `${t.role === "user" ? "User" : "Mates"}: ${t.content.slice(0, 600)}`).join("\n");
  try {
    const modelStartedAt = performance.now();
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
      headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: CHAT_MODEL,
        max_tokens: 400,
        usage: { include: true },
        reasoning: { effort: "low" },
        messages: [
          {
            role: "system",
            content: `You are ${leader.name}, chief of staff of a group chat of AI mates helping the user. Decide who handles the user's latest message. You never do the work yourself: anything that needs research, apps, writing, analysis or code goes to the fewest teammates whose roles fit (1–3), each with one concrete task, and needs_work is true. Answer yourself only quick conversation (greetings, thanks, a question about what the team is doing), with needs_work false. When you pick teammates, write a one-line handoff in your own voice addressed to them by name (e.g. "Scout, can you check prices? Ledger, compare it with the budget."); otherwise leave handoff empty.\nMembers (id: name — role):\n${roster}`,
          },
          { role: "user", content: `Recent conversation:\n${recent}\n\nLatest message to route:\n${latest.slice(0, 2_000)}` },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "group_turn",
            strict: true,
            schema: {
              type: "object",
              properties: {
                needs_work: { type: "boolean" },
                handoff: { type: "string" },
                assignments: {
                  type: "array",
                  items: { type: "object", properties: { mate_id: { type: "string" }, task: { type: "string" } }, required: ["mate_id", "task"], additionalProperties: false },
                },
              },
              required: ["needs_work", "handoff", "assignments"],
              additionalProperties: false,
            },
          },
        },
      }),
    });
    if (!response.ok) throw new Error(String(response.status));
    const result = (await response.json()) as { choices?: { message?: { content?: string } }[]; usage?: OpenRouterUsage };
    if (input.meter) void meterOpenRouter(input.meter, CHAT_MODEL, result.usage, { startedAt: modelStartedAt, response: result });
    return normalisePlan(planSchema.parse(JSON.parse(result.choices?.[0]?.message?.content ?? "null")), input.members, leader.id, latest);
  } catch {
    return { handoff: "", assignments: [{ mateId: leader.id, task: latest }] };
  }
}

export function speakerCard(mate: PersonaMate): WorkflowCard {
  return { kind: "speaker", phase: "done", label: mate.name, speaker: { id: mate.id, name: mate.name, color: mate.color, shape: mate.shape, gradient: gradientOf(mate.color) } };
}

export type HandoffStatus = "queued" | "working" | "done" | "waiting" | "failed";

const summary = (mate: PersonaMate) => ({ id: mate.id, name: mate.name, color: mate.color, shape: mate.shape, gradient: gradientOf(mate.color) });

export function handoffCard(leader: PersonaMate, items: { mate: PersonaMate; task: string; status: HandoffStatus }[], round?: number, asked = false): WorkflowCard {
  const tagged = items.filter((i) => i.task === "").map((i) => i.mate.name);
  return {
    kind: "handoff",
    phase: items.some((i) => i.status === "working" || i.status === "queued") ? "running" : "done",
    label: round ? `Round ${round}` : asked ? `You asked ${tagged.join(" and ")}` : `${leader.name} handed off`,
    handoff: { round, from: summary(leader), ...(asked && !round ? { asked: true } : {}), items: items.map((i) => ({ mate: summary(i.mate), task: i.task, status: i.status })) },
  };
}

const comparisonSchema = z.object({
  per_mate: z.array(z.object({ mate_id: z.string(), recommendation: z.string(), basis: z.string() })),
  disagreements: z.array(z.string()),
  suggestion: z.string(),
});

export async function comparisonCard(input: {
  leader: PersonaMate;
  mates: PersonaMate[];
  replies: { mateId: string; text: string }[];
  failed: PersonaMate[];
  question: string;
  signal: AbortSignal;
  meter?: MeterContext;
}): Promise<WorkflowCard> {
  const answered = input.mates.filter((mate) => input.replies.some((reply) => reply.mateId === mate.id && reply.text.trim()));
  const failed = input.mates.filter((mate) => input.failed.some((item) => item.id === mate.id) || !answered.some((item) => item.id === mate.id));
  const base = {
    kind: "comparison" as const,
    phase: "done" as const,
    label: `${input.leader.name}'s take`,
    comparison: {
      lead: { id: input.leader.id, name: input.leader.name },
      failedMates: failed.map(({ id, name }) => ({ id, name })),
    },
  };
  if (!answered.length) return { ...base, comparison: { ...base.comparison, perMate: [], disagreements: [], suggestion: "No mate could answer this time. Please try again." } };

  const roster = answered.map((mate) => ({
    id: mate.id,
    name: mate.name,
    role: mate.roleDescription || mate.role,
    answer: input.replies.find((reply) => reply.mateId === mate.id)!.text.slice(0, 4_000),
  }));
  const modelStartedAt = performance.now();
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.any([input.signal, AbortSignal.timeout(20_000)]),
    headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: CHAT_MODEL,
      max_tokens: 700,
      usage: { include: true },
      reasoning: { effort: "low" },
      messages: [
        { role: "system", content: `You are ${input.leader.name}, the lead mate. Turn the mates' answers into a short decision summary. Use only what each mate actually said. Give each answering mate a brief recommendation and the basis they stated; if either is absent, say "No clear recommendation" or "No basis given". List only substantive disagreements. If they agree, return an empty disagreements array. Give your own concise suggestion based only on the answers. Never write a recommendation for a mate who did not answer.` },
        { role: "user", content: JSON.stringify({ question: input.question.slice(0, 2_000), answers: roster, could_not_answer: failed.map((mate) => mate.name) }) },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "mate_comparison",
          strict: true,
          schema: {
            type: "object",
            properties: {
              per_mate: { type: "array", items: { type: "object", properties: { mate_id: { type: "string" }, recommendation: { type: "string" }, basis: { type: "string" } }, required: ["mate_id", "recommendation", "basis"], additionalProperties: false } },
              disagreements: { type: "array", items: { type: "string" } },
              suggestion: { type: "string" },
            },
            required: ["per_mate", "disagreements", "suggestion"],
            additionalProperties: false,
          },
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`Comparison summary failed: ${response.status}`);
  const result = (await response.json()) as { choices?: { message?: { content?: string } }[]; usage?: OpenRouterUsage };
  if (input.meter) void meterOpenRouter(input.meter, CHAT_MODEL, result.usage, { startedAt: modelStartedAt, response: result });
  const summary = comparisonSchema.parse(JSON.parse(result.choices?.[0]?.message?.content ?? "null"));
  const rows = new Map(summary.per_mate.map((row) => [row.mate_id, row]));
  const perMate = answered.map((mate) => {
    const row = rows.get(mate.id);
    return {
      mate: { id: mate.id, name: mate.name, role: mate.roleDescription || mate.role },
      recommendation: row?.recommendation.trim().slice(0, 300) || "No clear recommendation",
      basis: row?.basis.trim().slice(0, 400) || "No basis given",
    };
  });
  const suggestion = summary.suggestion.trim().slice(0, 600);
  if (!suggestion) throw new Error("Comparison summary has no suggestion");
  const disagreements = answered.length > 1 ? summary.disagreements.map((item) => item.trim().slice(0, 300)).filter(Boolean).slice(0, 3) : [];
  return { ...base, comparison: { ...base.comparison, perMate, disagreements, suggestion } };
}
