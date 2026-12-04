import { TooltipProvider } from "./components/ui/Tooltip.tsx";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider } from "./auth/AuthProvider.tsx";
import { Notch } from "./notch/Notch.tsx";
import { BarData, useBarAccount } from "./summon/BarSession.tsx";
import "./styles.css";

// The notch is always black, whatever the app's theme, so it reads as part of the camera housing.
// Its page sets Nightly dark in notch.html and never touches the shared appearance.
document.documentElement.dataset.platform = window.mates.platform;

/** Signed in, the notch shows and asks your real mates; signed out, it opens to a way into Mates. */
function NotchRoot() {
  const account = useBarAccount();
  if (!account) return <Notch signedIn={false} />;
  return (
    <BarData account={account} surface="notch">
      <Notch signedIn />
    </BarData>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <AuthProvider>
        <NotchRoot />
      </AuthProvider>
    </TooltipProvider>
  </StrictMode>,
);
