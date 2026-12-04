/** Older mobile browsers have AbortController but not the newer AbortSignal factories. */
export function timeoutSignal(milliseconds: number) {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(milliseconds);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), milliseconds);
  return controller.signal;
}

export function anySignal(signals: AbortSignal[]) {
  if (typeof AbortSignal.any === "function") return AbortSignal.any(signals);
  const controller = new AbortController();
  const abort = () => {
    controller.abort();
    for (const signal of signals) signal.removeEventListener("abort", abort);
  };
  if (signals.some((signal) => signal.aborted)) abort();
  else for (const signal of signals) signal.addEventListener("abort", abort, { once: true });
  return controller.signal;
}
