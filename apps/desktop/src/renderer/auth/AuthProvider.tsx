import { ClerkProvider } from "@clerk/electron/react";
import type { ReactNode } from "react";

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

const stay = () => undefined;

export function AuthProvider({ children }: { children: ReactNode }) {
  if (!publishableKey)
    return (
      <div className="m-auto max-w-sm p-6 text-center text-sm text-ink-soft">
        Set VITE_CLERK_PUBLISHABLE_KEY in apps/desktop/.env to sign in (see .env.example).
      </div>
    );
  return (
    <ClerkProvider publishableKey={publishableKey} routerPush={stay} routerReplace={stay}>
      {children}
    </ClerkProvider>
  );
}
