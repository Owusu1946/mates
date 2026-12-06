/** Offline only: reads an explicit JSONL export; never loads server env, DB or inference clients. */
import { readFileSync } from "node:fs";
import { reportPerformance } from "../src/evaluation/performance.js";
try {
  const args = process.argv.slice(2);
  if (args.length !== 1) throw new Error("Usage: performance-report.ts measurements.jsonl");
  console.log(JSON.stringify(reportPerformance(readFileSync(args[0]!, "utf8")), null, 2));
} catch {
  console.error("Offline performance report failed. Provide one readable JSONL export."); process.exitCode = 1;
}
