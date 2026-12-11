import { AuthenticateWithRedirectCallback, ClerkFailed, ClerkProvider, useAuth, useClerk, useSignIn, useSignUp, useUser } from "@clerk/react";
import type { ReactNode } from "react";
import { Button } from "../components/ui/Button.tsx";

export { useAuth, useClerk, useSignIn, useSignUp, useUser };

export function AuthProvider({ publishableKey, children }: { publishableKey: string; children: ReactNode }) {
  return (
    <ClerkProvider publishableKey={publishableKey} signInFallbackRedirectUrl="/" signUpFallbackRedirectUrl="/">
      <ClerkFailed>
        <div role="alert" className="m-auto flex max-w-sm flex-col items-center gap-3 p-6 text-center">
          <p>Couldn’t connect to sign-in. Check your connection and try again.</p>
          <Button variant="outline" onClick={() => window.location.reload()}>Try again</Button>
        </div>
      </ClerkFailed>
      {children}
    </ClerkProvider>
  );
}

export function RedirectCallback() {
  return <AuthenticateWithRedirectCallback signInFallbackRedirectUrl="/" signUpFallbackRedirectUrl="/" />;
}
