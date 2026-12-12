import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../../lib/utils.ts";

/** How long the old words stay to roll away: --motion-open, with a frame to spare. */
const LEAVE_MS = 270;

/**
 * Words that tip over when they change (styles.css `.flip-text`): the old ones roll away on the X
 * axis as the new ones roll in. `value` says when it changed; the first showing doesn't move.
 */
export function FlipText({ value, children, className }: { value: string; children: ReactNode; className?: string }) {
  const [leaving, setLeaving] = useState<{ value: string; node: ReactNode } | null>(null);
  const shown = useRef({ value, node: children });
  const changed = useRef(false);

  useEffect(() => {
    if (shown.current.value === value) {
      shown.current = { value, node: children };
      return;
    }
    setLeaving(shown.current);
    shown.current = { value, node: children };
    changed.current = true;
    const timer = setTimeout(() => setLeaving(null), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [value, children]);

  return (
    <span className={cn("flip-text min-w-0", className)}>
      {leaving && (
        <span key={`out-${leaving.value}`} aria-hidden="true" className="flip-out min-w-0 truncate">
          {leaving.node}
        </span>
      )}
      <span key={`in-${value}`} className={cn("min-w-0 truncate", changed.current && "flip-in")}>
        {children}
      </span>
    </span>
  );
}
