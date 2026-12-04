import { z } from "zod";

const overrideSchema = z.object({
  reasoning_effort: z.enum(["none", "minimal", "low", "medium", "high", "xhigh", "max"]).optional(),
  verbosity: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
  max_tokens: z.number().int().positive().optional(),
}).strict();
const modelOverrides = z.record(z.string().trim().min(1), overrideSchema);
const configSchema = z.object({
  chat: modelOverrides.optional(),
  greeting: modelOverrides.optional(),
  plain_chat: modelOverrides.optional(),
  browser: modelOverrides.optional(),
  computer: modelOverrides.optional(),
  summary: modelOverrides.optional(),
}).strict();
type Task = keyof z.infer<typeof configSchema>;
type Override = z.infer<typeof overrideSchema>;
type Capability = {
  id: string;
  supported_parameters?: string[];
  reasoning?: { mandatory?: boolean; supported_efforts?: string[] | null };
  top_provider?: { max_completion_tokens?: number | null };
  context_length?: number;
};
export type RequestSettings = {
  reasoning?: { effort: NonNullable<Override["reasoning_effort"]> };
  verbosity?: Override["verbosity"];
  max_tokens?: number;
  provider?: { require_parameters: true };
};

export class ModelSettingsError extends Error {
  constructor(message: string) { super(message); this.name = "ModelSettingsError"; }
}

function configuration(): z.infer<typeof configSchema> {
  const raw = process.env.OPENROUTER_TASK_SETTINGS;
  if (!raw?.trim()) return {};
  let json: unknown;
  try { json = JSON.parse(raw); }
  catch { throw new ModelSettingsError("OPENROUTER_TASK_SETTINGS must be valid JSON."); }
  const parsed = configSchema.safeParse(json);
  if (!parsed.success) throw new ModelSettingsError(`Invalid OPENROUTER_TASK_SETTINGS at ${parsed.error.issues.map((issue) => issue.path.join(".") || "root").join(", ")}. Use supported task names and reasoning_effort, verbosity or positive integer max_tokens.`);
  return parsed.data;
}

// Public metadata only; no credentials or inference. Reuse it across configured requests.
let catalog: { expires: number; models: Capability[] } | undefined;
let pending: Promise<Capability[]> | undefined;
async function capabilities(): Promise<Capability[]> {
  if (catalog && Date.now() < catalog.expires) return catalog.models;
  pending ??= (async () => {
    try {
      const response = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(5_000) });
      if (!response.ok) throw new Error("catalog unavailable");
      const body = await response.json() as { data?: unknown };
      if (!Array.isArray(body.data) || !body.data.length) throw new Error("invalid catalog");
      const models = body.data.filter((item): item is Capability => !!item && typeof item === "object" && typeof item.id === "string");
      if (!models.length) throw new Error("empty catalog");
      catalog = { expires: Date.now() + 30 * 60_000, models };
      return models;
    } catch {
      throw new ModelSettingsError("Cannot validate configured model settings: OpenRouter capability metadata is unavailable. Retry or remove the override; it has not been sent to inference.");
    }
  })().finally(() => { pending = undefined; });
  return pending;
}

async function settingsFor(tasks: Task[], model: string): Promise<RequestSettings> {
  const config = configuration();
  const override: Override = Object.assign({}, ...tasks.map((task) => config[task]?.[model]));
  if (!Object.keys(override).length) return {};
  const capability = (await capabilities()).find((item) => item.id === model);
  const label = `${tasks.at(-1)} settings for ${model}`;
  if (!capability || !Array.isArray(capability.supported_parameters)) throw new ModelSettingsError(`Cannot verify ${label}: use a model ID advertised by OpenRouter or remove the override.`);
  const supported = capability.supported_parameters;
  const requireParameter = (parameter: string) => {
    if (!supported.includes(parameter)) throw new ModelSettingsError(`Unsupported ${label}: ${parameter} is not advertised by this model.`);
  };
  if (override.reasoning_effort !== undefined) {
    requireParameter("reasoning");
    const reasoning = capability.reasoning;
    if (override.reasoning_effort === "none" && reasoning?.mandatory) throw new ModelSettingsError(`Unsupported ${label}: reasoning is mandatory.`);
    const efforts = reasoning?.supported_efforts;
    // A null list accepts all gateway effort values; omission means no effort selector.
    if (efforts !== null && (!Array.isArray(efforts) || !efforts.includes(override.reasoning_effort))) throw new ModelSettingsError(`Unsupported ${label}: reasoning effort ${override.reasoning_effort} is not advertised.`);
  }
  if (override.verbosity !== undefined) requireParameter("verbosity");
  if (override.max_tokens !== undefined) {
    requireParameter("max_tokens");
    const limit = capability.top_provider?.max_completion_tokens ?? capability.context_length;
    if (typeof limit === "number" && override.max_tokens > limit) throw new ModelSettingsError(`Unsupported ${label}: max_tokens exceeds the advertised limit ${limit}.`);
  }
  return {
    ...(override.reasoning_effort !== undefined ? { reasoning: { effort: override.reasoning_effort } } : {}),
    ...(override.verbosity !== undefined ? { verbosity: override.verbosity } : {}),
    ...(override.max_tokens !== undefined ? { max_tokens: override.max_tokens } : {}),
    // A model-level catalog is not proof every routed provider supports every parameter.
    provider: { require_parameters: true },
  };
}

export const taskSettings = (task: Task, model: string) => settingsFor([task], model);
/** Greeting-only overrides never apply to actionable follow-ups classified as ordinary chat. */
export const chatSettings = (model: string, trivial: boolean) => settingsFor(trivial ? ["chat", "greeting"] : ["chat"], model);
export const summarySettings = (model: string) => taskSettings("summary", model);
