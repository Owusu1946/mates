import { AuthProvider as ClerkAuthProvider } from "./clerk.tsx";
import type { ReactNode } from "react";

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

/**
 * The same Mates account as the phone. The facade selects browser sessions or Electron's
 * encrypted session storage without changing the shared sign-in screens.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  if (!publishableKey)
    return (
      <div className="m-auto max-w-sm p-6 text-center text-sm text-ink-soft">
        Set VITE_CLERK_PUBLISHABLE_KEY in apps/desktop/.env to sign in (see .env.example).
      </div>
    );
  return (
    <ClerkAuthProvider publishableKey={publishableKey}>
      {children}
    </ClerkAuthProvider>
  );
}
