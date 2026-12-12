import { Button } from "../components/ui/Button.tsx";

export function MicButton({ onStart, size = "icon-sm" }: { onStart: () => void; size?: "icon" | "icon-sm" }) {
  return <Button variant="ghost-muted" size={size} icon="mic" aria-label="Dictate" title="Voice to text isn’t available yet" disabled onClick={onStart} />;
}
