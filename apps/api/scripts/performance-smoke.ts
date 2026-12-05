import { setTimeout as delay } from "node:timers/promises";
import { measureOperation, type PerformanceFlow, type PerformanceStage } from "../src/performance.js";

// Timer/report smoke samples only. No model, provider, database, HTTP or environment loader.
// The programmed delay is artificial; its observed duration is NOT app latency.
const stages: [PerformanceStage, PerformanceFlow][] = [
  ["provider_call", "email"], ["provider_call", "calendar"], ["provider_call", "places"],
  ["rides_lookup", "rides"], ["reminder_write", "reminder"], ["document_build", "document"],
];
for (const [stage, flow] of stages) {
  for (let sample = 0; sample < 5; sample++) {
    for (const result of ["ok", "error", "cancelled"] as const) {
      try {
        await measureOperation({ stage, flow, cohort: "local_stub", enabled: true }, async () => {
          await delay(5);
          if (result === "error") throw new Error("stub failure");
          if (result === "cancelled") throw new DOMException("stub cancellation", "AbortError");
          return true;
        });
      } catch { /* Expected failure/cancellation samples. No retries. */ }
    }
  }
}
