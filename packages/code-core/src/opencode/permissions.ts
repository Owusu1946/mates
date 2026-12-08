import type { ApprovalDecision, ApprovalKind, PermissionMode } from "../items.js";

/**
 * opencode's permission rules for each mode, ported from T3 Code's `openCodePermissionRules`
 * (packages/provider-opencode/src/server/adapter.ts). opencode has no OS sandbox, so the rules
 * are the whole policy: a mode is enforced by opencode itself, never by us answering for you.
 * The last matching rule wins.
 */
export type PermissionRule = { permission: string; pattern: string; action: "allow" | "deny" | "ask" };

const ALWAYS_ALLOWED = ["question", "read", "glob", "grep", "lsp", "todowrite", "task", "skill"];
const RESTRICTED = ["bash", "edit", "webfetch", "websearch", "codesearch", "external_directory", "doom_loop"];

export function permissionRules(mode: PermissionMode): PermissionRule[] {
  if (mode === "full-access") {
    return [
      { permission: "*", pattern: "*", action: "allow" },
      { permission: "external_directory", pattern: "*", action: "allow" },
    ];
  }
  // Subagents start with only the denies, so they come first and close the gap before the asks.
  const rules: PermissionRule[] = [
    { permission: "*", pattern: "*", action: "deny" },
    ...RESTRICTED.map((permission) => ({ permission, pattern: "*", action: "deny" as const })),
    { permission: "*", pattern: "*", action: "ask" },
    ...RESTRICTED.map((permission) => ({ permission, pattern: "*", action: "ask" as const })),
    ...ALWAYS_ALLOWED.map((permission) => ({ permission, pattern: "*", action: "allow" as const })),
    { permission: "read", pattern: "*.env", action: "ask" },
    { permission: "read", pattern: "*.env.*", action: "ask" },
    { permission: "read", pattern: "*.env.example", action: "allow" },
  ];
  if (mode === "auto-accept-edits") rules.push({ permission: "edit", pattern: "*", action: "allow" });
  return rules;
}

/** What a request is about, for the approval card (T3 Code's `openCodePermissionRequestKind`). */
export function approvalKind(permission: string, tool?: string): ApprovalKind {
  const name = permission.toLowerCase();
  const toolName = tool?.toLowerCase() ?? "";
  const edits = ["edit", "write", "patch", "apply_patch"];
  if (edits.includes(name) || edits.includes(toolName)) return "file-change";
  if (["read", "glob", "grep", "lsp", "external_directory"].includes(name) || toolName === "read" || /glob|grep|search/.test(toolName)) {
    return "file-read";
  }
  return "command";
}

/**
 * opencode's reply for a decision (T3 Code's `toOpenCodePermissionReply`). Its "always" holds for
 * every session of the project, not just this run.
 */
export function permissionReply(decision: ApprovalDecision): "once" | "always" | "reject" {
  if (decision === "accept") return "once";
  if (decision === "acceptAlways") return "always";
  return "reject";
}
