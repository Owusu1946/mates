import { useAuth as useClerkAuth } from "@clerk/electron/react";
import type { ReactNode } from "react";
import { OfflineAccountContext, savedAccount } from "../auth/account.ts";
import { AuthProvider } from "../auth/AuthProvider.tsx";
import { Button } from "../components/ui/Button.tsx";
import { DataProvider } from "../remote/DataProvider.tsx";


export function useBarAccount(): string | null | undefined {
  const { isLoaded, isSignedIn, userId } = useClerkAuth();
  if (isLoaded) return isSignedIn && userId ? userId : null;
  return savedAccount()?.id ?? undefined;
}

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
  if (account === undefined) return <div className="h-14" />;
  if (account === null) return <SignedOutRow onOpenMates={onOpenMates} />;
  return (
    <BarData account={account} surface={surface}>
      {children}
    </BarData>
  );
}
