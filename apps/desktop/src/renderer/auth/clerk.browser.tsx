import { AuthenticateWithRedirectCallback, ClerkProvider, useAuth, useClerk, useSignIn, useSignUp, useUser } from "@clerk/react";
import type { ReactNode } from "react";

export { useAuth, useClerk, useSignIn, useSignUp, useUser };

export function AuthProvider({ publishableKey, children }: { publishableKey: string; children: ReactNode }) {
  return <ClerkProvider publishableKey={publishableKey}>{children}</ClerkProvider>;
}

export function RedirectCallback() {
  return <AuthenticateWithRedirectCallback signInFallbackRedirectUrl="/" signUpFallbackRedirectUrl="/" />;
}
