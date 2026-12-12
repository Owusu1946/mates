import { cn } from "../lib/utils.ts";
import type { RunStatus } from "./runItems.ts";

const LABEL: Record<RunStatus, string> = { working: "Working", waiting: "Needs you", done: "Done", ready: "Stopped", failed: "Couldn’t finish" };

export function RunStatusDot({ status }: { status: RunStatus }) {
  return (
    <span role="img" aria-label={LABEL[status]} className="flex size-4 shrink-0 items-center justify-center">
      <span className={cn("size-1.5 rounded-full", status === "working" && "status-pulse bg-brand", status === "waiting" && "bg-caution", status === "done" && "bg-ok", status === "ready" && "bg-ink-soft", status === "failed" && "bg-danger-ink")} />
    </span>
  );
}
