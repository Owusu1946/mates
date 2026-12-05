/** Offline only. Never imports server initialization or invokes an inference API. */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { reportMeasurements } from "../src/evaluation/measurements.js";
import { scenarioInventory } from "../src/evaluation/scenarios.js";

const apiRoot = fileURLToPath(new URL("../", import.meta.url));
const prompts = [
  { name: "agent", before: ["agent-chat.ts", "instructions"], after: ["chat-instructions.ts", "agentInstructions"] },
  { name: "lookup", before: ["agent-chat.ts", "lookupInstructions"], after: ["chat-instructions.ts", "lookupInstructions"] },
  { name: "memory", before: ["memory.ts", "EXTRACTION_PROMPT"], after: ["memory-extraction.ts", "EXTRACTION_PROMPT"] },
  { name: "outbound-review", before: ["outbound-check.ts", "REVIEW_PROMPT"], after: ["outbound-check.ts", "REVIEW_PROMPT"] },
  { name: "browser", before: ["browser.ts", "browserInstructions"], after: ["browser.ts", "browserInstructions"] },
];
function literal(source: string, name: string) {
  const match = new RegExp("const " + name + " = `((?:\\\\.|[^`])*)`;").exec(source);
  if (!match) throw new Error(`Cannot locate static prompt literal: ${name}`);
  return match[1]!; // Source characters, not decoded request text or tokens.
}
function fingerprint(source: string) {
  return { sourceLiteralChars: source.length, sha256: createHash("sha256").update(source).digest("hex") };
}
function baselinePrompt(revision: string, locations: string[][]) {
  for (const [path, name] of locations) {
    try {
      const source = execFileSync("git", ["show", `${revision}:apps/api/src/${path}`], { cwd: apiRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      return fingerprint(literal(source, name!));
    } catch { /* A prompt may have moved between the compared revisions. */ }
  }
  throw new Error("Cannot locate baseline prompt in known source locations");
}

try {
  const [command, ...args] = process.argv.slice(2);
  if (command === "report" && args.length === 1) {
    console.log(JSON.stringify(reportMeasurements(readFileSync(args[0]!, "utf8")), null, 2));
  } else if (command === "check" && (args.length === 0 || (args.length === 2 && args[0] === "--baseline"))) {
    const read = (path: string) => readFileSync(new URL(path, new URL("../", import.meta.url)), "utf8");
    const inventory = scenarioInventory(JSON.parse(read("evals/chat-prompts.json")), JSON.parse(read("evals/specialist-prompts.json")));
    const baseline = args[1] ? execFileSync("git", ["rev-parse", "--verify", "--end-of-options", `${args[1]}^{commit}`], { cwd: apiRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim() : null;
    const comparisons = prompts.map(({ name, before, after }) => {
      const candidate = fingerprint(literal(read(`src/${after[0]}`), after[1]!));
      const prior = baseline ? baselinePrompt(baseline, [before, after]) : null;
      return { name, baseline: prior, candidate, sourceLiteralCharDelta: prior ? candidate.sourceLiteralChars - prior.sourceLiteralChars : null };
    });
    console.log(JSON.stringify({ version: 1, mode: "offline-fixture-and-source-check", generatedAt: new Date().toISOString(), baselineRevision: baseline, candidateRevision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: apiRoot, encoding: "utf8" }).trim(), candidateIncludesWorkingTree: true, inventory, promptLiterals: comparisons, quality: "unmeasured", cost: "unmeasured", latency: "unmeasured" }, null, 2));
  } else {
    throw new Error("Usage: ai-eval.ts check [--baseline REV] | report measurements.jsonl");
  }
} catch (error) {
  // Do not echo arbitrary file contents or subprocess output into reports.
  console.error(error instanceof Error && error.message.startsWith("Usage:") ? error.message : "Offline evaluation failed: check arguments, fixture validity, baseline revision, and input paths.");
  process.exitCode = 1;
}
