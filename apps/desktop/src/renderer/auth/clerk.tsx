import { ClerkProvider } from "@clerk/electron/react";
export { useAuth, useClerk, useSignIn, useSignUp, useUser } from "@clerk/electron/react";
import type { ReactNode } from "react";

export function AuthProvider({ publishableKey, children }: { publishableKey: string; children: ReactNode }) {
  return <ClerkProvider publishableKey={publishableKey} routerPush={() => undefined} routerReplace={() => undefined}>{children}</ClerkProvider>;
}

export function RedirectCallback() {
  return null;
}
