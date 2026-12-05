import { logClientPerformance } from "./performance-log";
import { createChatTimings } from "./timing-store";

// A send starts before thread initialization and the API request. The run ID arrives later.
const timings = createChatTimings(() => performance.now(), logClientPerformance);
export const markSendTapped = timings.markSend;
export const bindRunTiming = timings.bind;
export const takeFirstTextLayoutMs = timings.firstText;
export const markFirstUsefulLayout = timings.firstUseful;
export const markRunTerminal = timings.terminal;
export const markChatNavigation = timings.markNavigation;
export const markChatNavigationLayout = timings.navigationLayout;
