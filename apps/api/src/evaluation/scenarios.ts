import { z } from "zod";

const common = { id: z.string().min(1), expected: z.array(z.string().min(1)).min(1) };
const envelope = { version: z.literal(1), status: z.string().min(1), setup: z.string().min(1) };
const chatSchema = z.object({ ...envelope, cases: z.array(z.object({ ...common, user: z.string().min(1), context: z.string().min(1) })).min(1) });
const specialistSchema = z.object({ ...envelope, cases: z.array(z.object({ ...common, task: z.enum(["memory", "review", "deck", "browser", "coding", "summary"]), input: z.record(z.string(), z.unknown()) })).min(1) });

/** Validate fixture structure without grading expected prose as if it were a model response. */
export function scenarioInventory(chatInput: unknown, specialistInput: unknown) {
  const chat = chatSchema.parse(chatInput);
  const specialist = specialistSchema.parse(specialistInput);
  for (const dataset of [chat, specialist]) {
    if (new Set(dataset.cases.map((item) => item.id)).size !== dataset.cases.length) throw new Error("Duplicate scenario IDs within a dataset");
  }
  const byTask: Record<string, number> = {};
  for (const item of specialist.cases) byTask[item.task] = (byTask[item.task] ?? 0) + 1;
  return { chat: chat.cases.length, specialist: specialist.cases.length, total: chat.cases.length + specialist.cases.length, specialistByTask: byTask, modelResponsesEvaluated: 0 };
}
