import { Button } from "../components/ui/Button.tsx";

export function MicButton({ onStart, size = "icon-sm" }: { onStart: () => void; size?: "icon" | "icon-sm" }) {
  return <Button variant="ghost-muted" size={size} icon="mic" aria-label="Dictate" title="Dictate" onClick={onStart} />;
}
