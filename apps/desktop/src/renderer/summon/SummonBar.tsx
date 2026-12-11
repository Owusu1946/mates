import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BarSession } from "./BarSession.tsx";
import { SummonPanel } from "./SummonPanel.tsx";

export function SummonBar() {
  const [session, setSession] = useState(0);
  const [shown, setShown] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = root.current!;
    const observer = new ResizeObserver(() => window.mates.summon.resize(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => window.mates.summon.onShown(() => setShown((count) => count + 1)), []);

  return (
    // The padding holds the whole shadow: the window is square and see-through, so a shadow that
    // spilled past it would be cut off at the window's edge. No blur either: a see-through window
    // can't blur the apps behind it, so the pill is solid.
    <div ref={root} className="px-6 pt-3 pb-8">
      <div className="overflow-hidden rounded-[26px] border border-line bg-raised text-ink shadow-[0_10px_28px_-10px_rgb(0_0_0/0.35),0_2px_6px_-2px_rgb(0_0_0/0.12)] dark:border-white/10 dark:shadow-[0_10px_28px_-10px_rgb(0_0_0/0.8),0_2px_6px_-2px_rgb(0_0_0/0.4)]">
        <BarSession surface="summon" onOpenMates={() => window.mates.summon.openInMates({ mateId: null })}>
          <SummonPanel
            key={session}
            focusSignal={shown}
            onReset={() => setSession(session + 1)}
            onHide={() => window.mates.summon.hide()}
            onOpenInMates={(handoff) => window.mates.summon.openInMates(handoff)}
          />
        </BarSession>
      </div>
    </div>
  );
}
