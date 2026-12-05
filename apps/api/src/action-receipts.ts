import type { WorkflowCard } from "./integrations.js";

export type ActionReceipt = NonNullable<WorkflowCard["plan"]>["actions"][number];
type Item = Record<string, unknown>;
const object = (value: unknown): Item | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Item : undefined;
const text = (value: unknown, limit = 400) => typeof value === "string" && value.trim() ? value.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, limit) : undefined;

/** Inspect envelope fields, not arbitrary email/document contents. */
export function actionConfirmation(value: unknown, depth = 0): "confirmed" | "failed" | "unconfirmed" {
  const item = object(value);
  if (!item || depth > 8) return "unconfirmed";
  if (item.success === false || item.successful === false || Boolean(item.error)
    || [item.status, item.status_code, item.statusCode].some(v => typeof v === "number" && v >= 400)) return "failed";
  const children = [item.response, item.response_data, item.data, ...(Array.isArray(item.results) ? item.results : [])].map(v => actionConfirmation(v, depth + 1));
  if (children.includes("failed")) return "failed";
  return item.success === true || item.successful === true || children.includes("confirmed") ? "confirmed" : "unconfirmed";
}

/** A batch entry must be present and match its action before it can confirm a receipt. */
export function actionResultAt(value: unknown, slugs: string[], index: number): unknown {
  const root = object(value);
  const data = object(root?.data);
  const results = Array.isArray(data?.results) ? data.results : Array.isArray(root?.results) ? root.results : undefined;
  if (!results) return slugs.length === 1 ? value : undefined;
  if (results.length !== slugs.length) return;
  const entry = object(results[index]);
  return entry && (typeof entry.tool_slug !== "string" || entry.tool_slug === slugs[index]) ? entry : undefined;
}

export function receiptEntity(value: unknown): Item {
  let item = object(value) ?? {};
  for (let depth = 0; depth < 8; depth++) {
    const nested = object(item.response) ?? object(item.response_data) ?? object(item.data);
    if (!nested) break;
    item = nested;
  }
  return item;
}

export function receiptLinks(entity: Item) {
  const labels: Record<string, string> = { htmlLink: "Open in Calendar", webViewLink: "Open document", permalink: "Open", url: "Open", hangoutLink: "Join Meet", meetLink: "Join Meet" };
  const seen = new Set<string>();
  return Object.entries(labels).flatMap(([key, label]) => {
    const url = entity[key];
    if (typeof url !== "string" || !/^https:\/\//.test(url) || seen.has(url)) return [];
    seen.add(url);
    return [{ label, url }];
  }).slice(0, 3);
}

function when(start: string, end?: string, timezone?: string) {
  if (!Number.isFinite(Date.parse(start))) return;
  const options = { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" } as const;
  const format = (value: string) => {
    try { return new Date(value).toLocaleString("en-GB", { ...options, timeZone: timezone ?? "UTC" }); }
    catch { return new Date(value).toLocaleString("en-GB", { ...options, timeZone: "UTC" }); }
  };
  return `${format(start)}${end && Number.isFinite(Date.parse(end)) ? ` – ${format(end)}` : ""}`;
}

const people = (value: unknown) => {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return items.flatMap(v => {
    const label = typeof v === "string" ? text(v) : text(object(v)?.email ?? object(v)?.emailAddress);
    return label ? [label] : [];
  }).slice(0, 20).join(", ");
};

/** A confirmation receipt uses returned facts. Request-only details are explicitly labelled. */
export function appActionReceipt(input: {
  id: string; slug: string; args: Item; result: unknown; app?: string; logo?: string; completedAt?: string;
}): ActionReceipt {
  const verification = actionConfirmation(input.result);
  const base = { id: input.id, kind: "app" as const, app: input.app, logo: input.logo, verification };
  if (verification !== "confirmed") return {
    ...base, status: "failed", title: verification === "failed" ? "Action failed" : "Action not confirmed",
    details: [
      ...(text(input.args.summary ?? input.args.title ?? input.args.name ?? input.args.subject) ? [{ label: "Requested title", value: text(input.args.summary ?? input.args.title ?? input.args.name ?? input.args.subject)! }] : []),
      ...(people(input.args.recipient_email ?? input.args.to) ? [{ label: "Requested recipients", value: people(input.args.recipient_email ?? input.args.to) }] : []),
    ], error: verification === "failed" ? "The app reported a failure. Check the app before trying again." : "No confirmation came back. Check the app before trying again; it may have gone through.",
  };
  const entity = receiptEntity(input.result);
  const details: ActionReceipt["details"] = [];
  const add = (label: string, value: unknown) => { const clean = text(value); if (clean) details.push({ label, value: clean }); };
  let title = "Action completed";
  if (/^GOOGLECALENDAR_(CREATE|UPDATE|PATCH)_EVENT$/.test(input.slug)) {
    const name = text(entity.summary, 160);
    title = `${input.slug.includes("CREATE") ? "Created" : "Updated"} ${name ? `“${name}”` : "an event"}`;
    const start = object(entity.start), end = object(entity.end);
    const time = text(start?.dateTime);
    if (time) add("When", when(time, text(end?.dateTime), text(start?.timeZone)));
    else if (typeof start?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(start.date) && Number.isFinite(Date.parse(start.date))) {
      const startDay = start.date;
      const finalDay = typeof end?.date === "string" && Date.parse(end.date) > Date.parse(startDay)
        ? new Date(Date.parse(end.date) - 86_400_000).toISOString().slice(0, 10) : startDay;
      add("Date", startDay === finalDay ? startDay : `${startDay} – ${finalDay}`);
      add("All day", "Yes");
    }
    if (start?.timeZone) add("Timezone", start.timeZone);
    add("Guests", people(entity.attendees));
    if (!time && !start?.date) add("Requested time", when(String(input.args.start_datetime ?? ""), text(input.args.end_datetime), text(input.args.timezone)));
    if (!name) add("Requested title", input.args.summary);
  } else if (/^GMAIL_(SEND_EMAIL|CREATE_EMAIL_DRAFT|REPLY_TO_THREAD)$/.test(input.slug)) {
    title = input.slug.includes("DRAFT") ? "Created an email draft" : input.slug.includes("REPLY") ? "Sent an email reply" : "Sent an email";
    add("To", people(entity.to ?? entity.recipient_email));
    add("Subject", entity.subject);
    if (!details.some(d => d.label === "To")) add("Requested recipients", people(input.args.recipient_email ?? input.args.to));
    if (!details.some(d => d.label === "Subject")) add("Requested subject", input.args.subject);
  } else if (/GOOGLEDRIVE_.*(PERMISSION|SHARE)/.test(input.slug)) {
    title = "Updated document sharing";
    add("To", entity.emailAddress);
    const roles: Record<string, string> = { reader: "Can view", writer: "Can edit", commenter: "Can comment", owner: "Owner" };
    add("Access", typeof entity.role === "string" ? roles[entity.role] ?? "Access level not verified" : undefined);
    if (!entity.emailAddress) add("Requested recipient", input.args.email_address ?? input.args.emailAddress);
    if (!entity.role) add("Requested access", input.args.role);
  } else if (/_(CREATE|ADD|UPDATE)_TASK$/.test(input.slug)) {
    const name = text(entity.title ?? entity.content ?? entity.name, 160);
    title = `${input.slug.includes("UPDATE") ? "Updated" : "Created"} ${name ? `“${name}”` : "a task"}`;
    const due = object(entity.due);
    if (typeof due?.datetime === "string") add("Due", when(due.datetime, undefined, text(due.timezone)));
    else if (typeof due?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(due.date)) add("Due date", due.date);
    if (!name) add("Requested title", input.args.title ?? input.args.content ?? input.args.name);
  } else {
    const name = text(entity.title ?? entity.content ?? entity.name, 160);
    title = name ?? "Action completed";
    if (!name) add("Requested title", input.args.title ?? input.args.name ?? input.args.summary);
  }
  if (!details.length) add("Details", "The app confirmed the action but did not return further details.");
  return { ...base, status: "done", title, details, links: receiptLinks(entity), completedAt: input.completedAt ?? new Date().toISOString() };
}

/** Local reminders are confirmed from the saved row returned by the database. */
export function reminderReceipt(id: string, row: { id: string; title: string; remindAt: Date; link?: string | null; status?: string }, timezone?: string): ActionReceipt {
  return {
    id, kind: "reminder", app: "Reminder", title: row.title, status: "done", verification: "confirmed", completedAt: new Date().toISOString(),
    details: [{ label: "When", value: when(row.remindAt.toISOString(), undefined, timezone)! }],
    links: row.link?.startsWith("https://") ? [{ label: "Open link", url: row.link }] : undefined,
    ...(row.status === undefined || row.status === "pending" ? { undo: { kind: "reminder" as const, id: row.id, expiresAt: row.remindAt.toISOString() } } : {}),
  };
}

/** Only resource IDs on the returned entity qualify for an inverse, never nested attendee/message IDs. */
export function receiptResourceIdentifiers(value: unknown): Record<string, string> {
  const wrapper = object(value);
  if (!wrapper || ![wrapper.data, wrapper.response, wrapper.response_data].some(object)) return {};
  const entity = receiptEntity(value);
  return Object.fromEntries(["event_id", "eventId", "draft_id", "draftId", "id"].flatMap(key => typeof entity[key] === "string" && entity[key] ? [[key, entity[key] as string]] : []));
}

export function receiptHistory(result: unknown, receipts: ActionReceipt[], extra: Record<string, unknown> = {}) {
  const raw = JSON.stringify(result ?? null);
  const uncertain = receipts.some(receipt => receipt.status === "failed" || receipt.verification === "unconfirmed");
  return JSON.stringify({
    ...extra,
    ...(raw.length <= 80_000 ? { result } : { resultOmitted: true, note: "Provider output was too large for tool history; confirmed receipts are retained." }),
    providerReceipts: receipts,
    ...(uncertain ? { providerWriteUncertain: true, writeOutcomeNote: "Do not automatically repeat this mutation. It may have gone through. Verify the external outcome before making another change." } : {}),
  });
}
