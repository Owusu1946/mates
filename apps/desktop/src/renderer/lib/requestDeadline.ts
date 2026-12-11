// AbortSignal.any and AbortSignal.timeout are unavailable in older Safari.
export function requestDeadline(parent?: AbortSignal | null) {
  const controller = new AbortController();
  let expired = false;
  const abort = () => controller.abort(parent?.reason);
  if (parent?.aborted) abort();
  else parent?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, 15_000);
  return {
    signal: controller.signal,
    get expired() { return expired; },
    dispose() {
      clearTimeout(timer);
      parent?.removeEventListener("abort", abort);
    },
  };
}
