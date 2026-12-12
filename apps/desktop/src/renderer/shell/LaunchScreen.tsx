import { Button } from "../components/ui/Button.tsx";

export function LaunchScreen({
  caption = "Opening your workspace…",
  error,
  onRetry,
}: {
  caption?: string;
  error?: string | null;
  onRetry?: () => void;
}) {
  return (
    <div className="launch-screen" role={error ? "alert" : "status"} aria-busy={!error}>
      <span className="launch-wordmark" aria-label="Mates">
        mates
      </span>
      <p className="launch-caption">{error ?? caption}</p>
      {!error && <span className="launch-progress" aria-hidden="true" />}
      {error && onRetry && (
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
