export function accountLabelsFromHistory(
  messages: { role?: unknown; content?: unknown }[],
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const message of messages) {
    if (message.role !== "system" || typeof message.content !== "string") continue;
    try {
      const saved = JSON.parse(message.content).cooperAccountLabels;
      if (saved && typeof saved === "object")
        for (const [key, label] of Object.entries(saved)) {
          if (typeof label === "string") labels[key] = label;
        }
    } catch {}
  }
  return labels;
}
