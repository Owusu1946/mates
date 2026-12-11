import { Button } from "../components/ui/Button.tsx";
import type { SocialProvider } from "./OnboardingFlow.logic.ts";

/**
 * Apple and Google, through the platform auth facade: a native app link or the browser callback.
 */
export function SocialButtons({ onChoose }: { onChoose: (provider: SocialProvider) => void }) {
  return (
    <div className="flex flex-col gap-2.5">
      <Button variant="outline" size="xl" icon="apple" className="w-full" onClick={() => onChoose("apple")}>
        Continue with Apple
      </Button>
      <Button variant="outline" size="xl" icon="google" className="w-full" onClick={() => onChoose("google")}>
        Continue with Google
      </Button>
    </div>
  );
}
