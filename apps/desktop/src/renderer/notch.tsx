import { TooltipProvider } from "./components/ui/Tooltip.tsx";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider } from "./auth/AuthProvider.tsx";
import { Notch } from "./notch/Notch.tsx";
import { BarData, useBarAccount } from "./summon/BarSession.tsx";
import "./styles.css";

document.documentElement.dataset.platform = window.mates.platform;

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
