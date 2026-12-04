import { Platform } from "react-native";
import type { CallLiveActivityProps } from "./call-live-activity";
import { createCallActivityController } from "./call-activity-controller";
import type { UserInteractionEvent } from "expo-widgets";

type CallActivityFactory = import("expo-widgets").LiveActivityFactory<CallLiveActivityProps>;

let factory: CallActivityFactory | null = null;

function getFactory() {
  if (Platform.OS !== "ios") return null;
  if (factory) return factory;
  try {
    factory = (require("./call-live-activity") as { default: CallActivityFactory }).default;
    return factory;
  } catch (error) {
    // Expo Go, an older dev build, or disabled native support must not break calls.
    console.warn(
      "[call-live-activity] Factory unavailable:",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

const controller = createCallActivityController<CallLiveActivityProps>(
  getFactory,
  undefined,
  (operation, error) => console.warn(
    `[call-live-activity] ${operation} failed:`,
    error instanceof Error ? error.message : String(error),
  ),
);

export const startCallActivity = controller.start;
export const updateCallActivity = controller.update;
export const endCallActivity = controller.end;
export const clearOrphanedCallActivities = controller.clearOrphans;
export const getCurrentCallActivityCallId = controller.getCallId;
export const getCurrentCallActivityId = controller.getActivityId;

/** LiveActivityIntent delivers taps in the app process, including during an active background call. */
export function listenForCallActivityActions(listener: (event: UserInteractionEvent) => void) {
  if (!getFactory()) return () => {};
  try {
    const { addUserInteractionListener } = require("expo-widgets") as typeof import("expo-widgets");
    const subscription = addUserInteractionListener(listener);
    return () => subscription.remove();
  } catch (error) {
    console.warn("[call-live-activity] Controls unavailable:", error);
    return () => {};
  }
}
