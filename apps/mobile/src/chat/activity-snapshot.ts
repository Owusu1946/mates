import { runActivity, type RunStatus } from "@muse-clone/client-core";
export { isActivityStatus } from "@muse-clone/client-core";

export function activitySnapshot(content: Record<string, unknown>[], status: RunStatus, info: { id: string; createdAt?: string; updatedAt?: string }) {
  return runActivity(content, info.id, status, info.createdAt, info.updatedAt);
}
