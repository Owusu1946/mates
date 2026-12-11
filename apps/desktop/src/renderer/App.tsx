import { RedirectCallback, useAuth as useClerkAuth, useUser } from "./auth/clerk.tsx";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { forgetAccount, OfflineAccountContext, saveAccount, savedAccount, useAuth, useOnline } from "./auth/account.ts";
import { AuthProvider } from "./auth/AuthProvider.tsx";
import { rememberLeaderSetup, useLeaderSetup } from "./auth/useLeaderSetup.ts";
import { useCrew } from "./remote/crew.ts";
import { DataProvider, useForgetData } from "./remote/DataProvider.tsx";
import { forgetMessagePins } from "./remote/messagePins.ts";
import { useSignOutPc } from "./remote/pc.ts";
import { forgetSeen } from "./remote/seen.ts";
import { preferenceFromOnboarding } from "./settings/coding.logic.ts";
import { startCoding } from "./settings/coding.ts";
import { Onboarding } from "./onboarding/Onboarding.tsx";
import { AppLayout } from "./shell/AppLayout.tsx";
import { TitleBar } from "./shell/TitleBar.tsx";
import { LaunchScreen } from "./shell/LaunchScreen.tsx";
import { WorkspaceLoading } from "./shell/WorkspaceLoading.tsx";
import { isBrowser } from "./platform.ts";

export function App() {
  if (isBrowser && window.location.pathname === "/connected") return <ConnectionComplete />;
  return (
    <div className="flex h-full flex-col">
      <AuthProvider>
        {isBrowser && window.location.pathname === "/sso-callback" ? (
          <RedirectCallback />
        ) : <Session />}
      </AuthProvider>
    </div>
  );
}

function ConnectionComplete() {
  return (
    <div className="m-auto max-w-sm p-6 text-center">
      <h1 className="text-lg font-semibold">Back to Mates</h1>
      <p className="mt-2 text-sm text-ink-soft">Return to the tab where you started connecting. Mates will check whether the connection finished.</p>
      <a className="mt-4 inline-block text-sm text-brand underline" href="/">Open Mates</a>
    </div>
  );
}

/**
 * Signed out: the ways in. Signed in: setting up the lead mate if it isn't yet, then the app.
 * Until Clerk has loaded (slow, or offline, where it never does), the account last signed in here
 * opens from its saved copy (auth/account.ts), as T3 Code opens without a connection; once Clerk
 * says who you are, that's who it is.
 */
function Session() {
  const { isLoaded, isSignedIn, userId } = useClerkAuth();
  const online = useOnline();
  const saved = savedAccount();
  const account = isLoaded ? (isSignedIn ? userId : null) : (saved?.id ?? null);
  const [missedClerk, setMissedClerk] = useState(false);
  if (!online && !isLoaded && !missedClerk) setMissedClerk(true);
  useEffect(() => {
    if (!online || isLoaded || !missedClerk) return;
    const timer = setTimeout(() => window.location.reload(), 1500);
    return () => clearTimeout(timer);
  }, [online, isLoaded, missedClerk]);
  if (!account) {
    if (!isLoaded)
      return (
        <>
          <TitleBar />
          <LaunchScreen caption={online ? "Opening your workspace…" : "You’re offline. Connect to the internet to sign in."} />
        </>
      );
    return (
      <>
        <TitleBar />
        <Onboarding start={saved ? "signIn" : undefined} />
      </>
    );
  }
  return (
    <OfflineAccountContext value={isLoaded ? null : account}>
      <DataProvider key={account} userId={account}>
        <SignedIn userId={account} />
      </DataProvider>
    </OfflineAccountContext>
  );
}

function SignedIn({ userId }: { userId: string }) {
  const { signOut } = useAuth();
  const { user } = useUser();
  const forget = useForgetData();
  const signOutPc = useSignOutPc();
  const client = useQueryClient();
  const setup = useLeaderSetup();
  // Set up just now: the new crew has no projects yet.
  const [joined, setJoined] = useState(false);
  const saved = savedAccount();
  const email = user?.primaryEmailAddress?.emailAddress ?? (saved?.id === userId ? saved.email : undefined);
  const you = user?.firstName || user?.primaryEmailAddress?.emailAddress.split("@")[0] || (saved?.id === userId ? saved.name : "") || "there";
  useEffect(() => {
    if (user) saveAccount({ id: userId, name: you, ...(email ? { email } : {}) });
  }, [user, userId, you, email]);
  const leave = async () => {
    await signOutPc();
    await forget();
    forgetAccount();
    forgetSeen(userId);
    forgetMessagePins(userId);
    await signOut();
  };

  if (joined || setup.status === "done") return <Workspace you={you} email={email} joined={joined} onSignOut={() => void leave()} />;
  return (
    <>
      <TitleBar />
      {setup.status === "loading" && <LaunchScreen />}
      {setup.status === "needed" && (
        <Onboarding
          start="leader"
          onFinish={(result) => {
            startCoding(preferenceFromOnboarding(result.codes));
            void client.invalidateQueries({ queryKey: ["mates"] });
            rememberLeaderSetup(userId);
            setJoined(true);
          }}
        />
      )}
    </>
  );
}


function Workspace({ you, email, joined, onSignOut }: { you: string; email: string | undefined; joined: boolean; onSignOut: () => void }) {
  const live = useCrew();
  const online = useOnline();
  const { isLoaded } = useClerkAuth();
  if (!live.crew)
    return (
      <WorkspaceLoading
        error={online ? live.error : "You’re offline, and this account has nothing saved here yet."}
        onRetry={() => {
          if (!isLoaded) window.location.reload();
          else live.refresh();
        }}
      />
    );
  return (
    <>
      {!online && (
        <p role="status" className="pointer-events-none fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full border border-line bg-raised px-3 py-1 text-xs text-ink-soft shadow-md">
          Offline · showing what’s saved. Sending waits until you’re back.
        </p>
      )}
      <AppLayout you={you} email={email} crew={live.crew} unread={live.unread} onSeen={live.markSeen} hasProjects={joined ? false : undefined} onSignOut={onSignOut} />
    </>
  );
}
