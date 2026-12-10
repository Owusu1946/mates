import type { PermissionMode } from "./contextStrip.logic.ts";

/** The timeline's shapes, shared with the phone: @muse-clone/code-core/timeline. */
export type { LiveGroup, Patch, RunItem, RunStatus, Step, StepKind } from "@muse-clone/code-core/timeline";
import type { RunStatus } from "@muse-clone/code-core/timeline";

/** A run in a list: the sidebar's and a project page's rows. */
export type RunRow = { id: string; title: string; placeId: string; branch: string; where: "this PC" | "cloud"; pr: number | null; status: RunStatus; permissionMode: PermissionMode; undone: boolean; createdAt: string };

/** Where runs happen: a project (a folder on your computer or in the cloud) or a GitHub repo. */
export type CodePlace = { id: string; name: string; where: "this PC" | "cloud"; kind: "project" | "repo" };
