import { useAuth as useClerkAuth } from "@clerk/electron/react";
import type { ReactNode } from "react";
import { OfflineAccountContext, savedAccount } from "../auth/account.ts";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import { Button } from "../components/ui/Button.tsx";
import { DataProvider } from "../remote/DataProvider.tsx";

/**
 * The summon bar's and the notch's own sign-in: the same session as the main window (Clerk keeps
 * it for the app), and their own saved copy of your data so they never overwrite the main
 * window's. Offline, the account last signed in here; signed out, a way into Mates to sign in.
 */

/** Who's signed in here: their id, nobody (null), or not known yet (undefined). */
export function useBarAccount(): string | null | undefined {
  const { isLoaded, isSignedIn, userId } = useClerkAuth();
  if (isLoaded) return isSignedIn && userId ? userId : null;
  return savedAccount()?.id ?? undefined;
}

/** Your data, for whoever is signed in here (`account` from useBarAccount). */
export function BarData({ account, surface, children }: { account: string; surface: "summon" | "notch"; children: ReactNode }) {
  const { isLoaded } = useClerkAuth();
  return (
    <OfflineAccountContext value={isLoaded ? null : account}>
      <DataProvider key={account} userId={account} surface={surface}>
        {children}
      </DataProvider>
    </OfflineAccountContext>
  );
}

/** Signed out: what the bar says instead of asking. */
export function SignedOutRow({ onOpenMates }: { onOpenMates: () => void }) {
  return (
    <div className="flex h-14 items-center gap-3 px-4 text-sm">
      <span className="flex-1 text-ink-soft">Sign in to Mates to ask your mates from here.</span>
      <Button size="sm" variant="secondary" onClick={onOpenMates}>
        Open Mates
      </Button>
    </div>
  );
}

/** The summon pill's panel, signed in. */
export function BarSession({ surface, onOpenMates, children }: { surface: "summon" | "notch"; onOpenMates: () => void; children: ReactNode }) {
  return (
    <AuthProvider>
      <Gate surface={surface} onOpenMates={onOpenMates}>
        {children}
      </Gate>
    </AuthProvider>
  );
}

function Gate({ surface, onOpenMates, children }: { surface: "summon" | "notch"; onOpenMates: () => void; children: ReactNode }) {
  const account = useBarAccount();
  // Not known yet: the bar's height, empty, rather than a flash of sign-in.
  if (account === undefined) return <div className="h-14" />;
  if (account === null) return <SignedOutRow onOpenMates={onOpenMates} />;
  return (
    <BarData account={account} surface={surface}>
      {children}
    </BarData>
  );
}
