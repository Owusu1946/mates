import { TooltipProvider } from "./components/ui/Tooltip.tsx";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SummonBar } from "./summon/SummonBar.tsx";
import { startAppearance } from "./theme/appearance.ts";
import "./styles.css";

document.documentElement.dataset.platform = window.mates.platform;
startAppearance();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <SummonBar />
    </TooltipProvider>
  </StrictMode>,
);
