import { LaunchScreen } from "./LaunchScreen.tsx";
import { TitleBar } from "./TitleBar.tsx";

export function WorkspaceLoading({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return (
    <>
      <TitleBar />
      <LaunchScreen error={error} onRetry={onRetry} />
    </>
  );
}
