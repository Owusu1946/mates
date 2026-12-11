import { logClientPerformance } from "./performance-log";
import { createChatTimings } from "./timing-store";


const timings = createChatTimings(() => performance.now(), logClientPerformance);
export const markSendTapped = timings.markSend;
export const bindRunTiming = timings.bind;
export const takeFirstTextLayoutMs = timings.firstText;
export const markFirstUsefulLayout = timings.firstUseful;
export const markRunTerminal = timings.terminal;
export const markChatNavigation = timings.markNavigation;
export const markChatNavigationLayout = timings.navigationLayout;
