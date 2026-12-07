import type { WorkflowCard } from "@expojet/api-contract";

export type Action = NonNullable<WorkflowCard["plan"]>["actions"][number];
export type Row = { key: string; actions: Action[]; primary: string; secondary: string | null };


const SECONDARY = ["When", "Date", "To", "Access", "Channel", "Guests", "Subject", "Video", "Requested time", "Requested recipients", "Requested title"];

export function withoutOwnZone(value: string, zone: string | undefined) {
  return zone ? value.replace(` (${zone})`, "") : value;
}

const detail = (action: Action, label: string) => action.details.find((d) => d.label === label)?.value;

function rowFor(action: Action, zone: string | undefined): Row {
  const title = detail(action, "Title");
  const extra = SECONDARY.map((label) => ({ label, value: detail(action, label) })).find(row => row.value);
  return {
    key: action.id,
    actions: [action],
    primary: title ?? action.title,
    secondary: extra?.value ? withoutOwnZone(extra.label.startsWith("Requested") || extra.label === "Access" ? `${extra.label}: ${extra.value}` : extra.value, zone) : title ? action.title : null,
  };
}

function splitWhen(value: string) {
  const comma = value.indexOf(", ");
  return comma < 0 ? { day: value, time: "" } : { day: value.slice(0, comma), time: value.slice(comma + 2) };
}

function whenSummary(values: string[]) {
  const parts = values.map(splitWhen);
  const months = new Set(parts.map((p) => p.day.split(" ").at(-1)));
  const days = months.size === 1 ? `${parts.map((p) => p.day.split(" ").slice(0, -1).join(" ")).join(", ")} ${[...months][0]}` : parts.map((p) => p.day).join(", ");
  const times = new Set(parts.map((p) => p.time));
  return times.size === 1 && parts[0]!.time ? `${days} · ${parts[0]!.time}` : days;
}

function groupTitle(title: string, count: number) {
  const event = /^(Created|Updated) (?:an event|“[^”]*”)$/.exec(title);
  return event ? `${event[1]} ${count} events` : `${title} ×${count}`;
}

const sameGroup = (a: Action, b: Action) =>
  a.kind === b.kind && a.app === b.app && receiptStatus(a) === "Completed" && receiptStatus(b) === "Completed" && a.title.replace(/“[^”]*”/, "“”") === b.title.replace(/“[^”]*”/, "“”");

export function planRows(actions: Action[], { group, zone }: { group: boolean; zone?: string }): Row[] {
  const rows: Row[] = [];
  for (const action of actions) {
    const last = rows.at(-1);
    if (group && last && sameGroup(last.actions[0]!, action)) last.actions.push(action);
    else rows.push(rowFor(action, zone));
  }
  return rows.map((row) => {
    if (row.actions.length === 1) return row;
    const whens = row.actions.map((a) => detail(a, "When")).filter((v): v is string => !!v).map((v) => withoutOwnZone(v, zone));
    return { ...row, primary: groupTitle(row.actions[0]!.title, row.actions.length), secondary: whens.length === row.actions.length ? whenSummary(whens) : row.secondary };
  });
}

export function doneHeadline(actions: Action[]) {
  const done = actions.filter(action => receiptStatus(action) === "Completed").length;
  const failed = actions.filter(action => ["Failed", "Not confirmed"].includes(receiptStatus(action))).length;
  const skipped = actions.filter(action => action.status === "skipped").length;
  return [done ? `${done} ${done === 1 ? "action" : "actions"} completed` : "No actions completed", failed ? `${failed} not confirmed` : null, skipped ? `${skipped} skipped` : null].filter(Boolean).join(" · ");
}

export function receiptStatus(action: Action) {
  if (action.verification === "unconfirmed") return "Not confirmed";
  if (action.verification === "failed" || action.status === "failed") return "Failed";
  return ({ done: "Completed", skipped: "Skipped", running: "Working", proposed: "Proposed" })[action.status];
}


export function receiptControls(action: Action, now = Date.now()) {
  if (receiptStatus(action) !== "Completed") return { links: [], undoable: false };
  const expiry = action.undo?.expiresAt;
  return {
    links: (action.links ?? []).filter(link => /^https:\/\//.test(link.url)).slice(0, 3),
    undoable: Boolean(action.undo && (!expiry || Number.isFinite(Date.parse(expiry)) && Date.parse(expiry) > now)),
  };
}
