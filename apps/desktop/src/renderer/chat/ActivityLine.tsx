import type { Mate } from "../data/sampleCrew.ts";
import { MateAvatar } from "./MateAvatar.tsx";

/** The mate's face and loading-ui's typing dots while its answer is on the way. */
export function ActivityLine({ mate }: { mate: Mate }) {
  return (
    <div className="flex animate-fade items-center gap-2 text-ink-soft" role="status" aria-label={`${mate.name} is typing`}>
      <MateAvatar mate={{ ...mate, status: "thinking" }} size={18} />
      <span aria-hidden="true" className="flex h-5 items-center gap-1">
        {[0, 1, 2].map((dot) => <span key={dot} className="typing-dot size-1.5 rounded-full bg-current" style={{ animationDelay: `${dot * 160}ms` }} />)}
      </span>
    </div>
  );
}
