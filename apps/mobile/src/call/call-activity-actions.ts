/** Targets carry the session ID so a stale Lock Screen button cannot control a later call. */
export function callActivityAction(
  event: { source: string; target: string },
  activeCallId: string | null,
  activeActivityId: string | null,
): "end" | "speaker" | null {
  if (!activeActivityId || event.source !== activeActivityId || !activeCallId) return null;
  if (event.target === `end:${activeCallId}`) return "end";
  if (event.target === `speaker:${activeCallId}`) return "speaker";
  return null;
}
