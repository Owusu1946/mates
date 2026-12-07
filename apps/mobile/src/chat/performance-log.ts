import * as Crypto from "expo-crypto";
import type { PerformanceEvent, PerformanceOutcome, PerformanceStage } from "@expojet/api-contract";

/** Local console only; no extra HTTP traffic or persistent device identifiers. */
export function logClientPerformance(stage: PerformanceStage, durationMs: number, outcome: PerformanceOutcome, ref?: string) {
  if (process.env.EXPO_PUBLIC_PERFORMANCE_LOGS !== "1") return;
  void (async () => {
    const event: PerformanceEvent = {
      event: "app_performance", version: 1, sampleId: Crypto.randomUUID(), layer: "client",
      stage, flow: stage === "navigation_layout" ? "navigation" : "chat", outcome, durationMs,
      refHash: ref ? await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, ref) : null,
      cohort: __DEV__ ? "development" : "release",
    };
    console.info(JSON.stringify(event));
  })().catch(() => {});
}
