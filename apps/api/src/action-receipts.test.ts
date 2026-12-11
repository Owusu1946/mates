import { describe, expect, it } from "vitest";
import { appActionReceipt, reminderReceipt, receiptHistory } from "./action-receipts.js";
import { providerOutcomes } from "./provider-recovery.js";
const input = { id: "action1", slug: "GOOGLECALENDAR_CREATE_EVENT", args: { summary: "Requested name", start_datetime: "2026-12-06T09:00:00Z", attendees: ["requested@example.test"] } };

function receiptFor({ id, slug, args, result }: { id: string; slug: string; args: Record<string, unknown>; result: unknown }) {
  const [outcome] = providerOutcomes([slug], result);
  return appActionReceipt({ id, args, outcome: outcome! });
}

describe("confirmed action receipts", () => {
  it("uses returned event facts instead of repeating the proposed plan", () => {
    const receipt = receiptFor({ ...input, result: { successful: true, data: { id: "private-event-id", summary: "Saved name", start: { dateTime: "2026-12-06T10:00:00Z", timeZone: "Africa/Accra" }, end: { dateTime: "2026-12-06T11:00:00Z" }, attendees: [{ email: "actual@example.test" }], htmlLink: "https://calendar.google.com/event" } } });
    expect(receipt).toMatchObject({ status: "done", verification: "confirmed", title: "Created “Saved name”" });
    expect(receipt.details).toContainEqual({ label: "Guests", value: "actual@example.test" });
    expect(receipt.details.find(d => d.label === "When")?.value).toContain("10:00");
    expect(JSON.stringify(receipt)).not.toContain("private-event-id");
    expect(receipt.links).toEqual([{ label: "Open in Calendar", url: "https://calendar.google.com/event" }]);
  });
  it("labels request-only fields and does not invent a Meet link or recipients", () => {
    const receipt = receiptFor({ ...input, args: { ...input.args, create_meeting_room: true }, result: { successful: true, data: { id: "event" } } });
    expect(receipt.details).toContainEqual({ label: "Requested title", value: "Requested name" });
    expect(receipt.details.some(d => d.label === "When" || d.label === "Guests")).toBe(false);
    expect(receipt.links).toEqual([]);
  });
  it.each(["failed", "uncertain"] as const)("does not attach success links or undo to a %s outcome", status => {
    const receipt = appActionReceipt({ id: input.id, args: input.args, outcome: { slug: input.slug, index: 0, status, problem: "unknown" } });
    expect(receipt.status).toBe("failed");
    expect(receipt.links).toBeUndefined();
    expect(receipt.undo).toBeUndefined();
  });
  it("keeps sharing recipients and access level from the response", () => {
    const receipt = receiptFor({ ...input, slug: "GOOGLEDRIVE_CREATE_PERMISSION", args: { role: "writer" }, result: { successful: true, data: { emailAddress: "ama@example.test", role: "reader" } } });
    expect(receipt.details).toEqual([{ label: "To", value: "ama@example.test" }, { label: "Access", value: "Can view" }]);
  });
  it("uses the persisted reminder time and only supported HTTPS links", () => {
    const receipt = reminderReceipt("reminder", { id: "private-reminder", title: "Saved reminder", remindAt: new Date("2030-12-06T09:00:00Z"), link: "javascript:bad", status: "pending" }, "Africa/Accra");
    expect(receipt.title).toBe("Saved reminder");
    expect(receipt.links).toBeUndefined();
    expect(receipt.undo).toMatchObject({ kind: "reminder", id: "private-reminder", expiresAt: "2030-12-06T09:00:00.000Z" });
    expect(reminderReceipt("r", { id: "r", title: "Delivered", remindAt: new Date(), status: "sent" }).undo).toBeUndefined();
  });
});

it("shows the included all-day dates rather than an exclusive API end date", () => {
  const receipt = receiptFor({ ...input, result: { successful: true, data: { summary: "Trip", start: { date: "2030-12-06" }, end: { date: "2030-12-08" } } } });
  expect(receipt.details).toContainEqual({ label: "Date", value: "2030-12-06 – 2030-12-07" });
  expect(receipt.details).toContainEqual({ label: "All day", value: "Yes" });
});

it("retains receipts and approval fields when a raw response is oversized", () => {
  const receipt = receiptFor({ ...input, result: { successful: true, data: { id: "event" } } });
  const saved = JSON.parse(receiptHistory({ data: "x".repeat(100_000) }, [receipt], { approvedKeys: ["local-grant"] }));
  expect(saved.providerReceipts).toEqual([receipt]);
  expect(saved.approvedKeys).toEqual(["local-grant"]);
  expect(saved.resultOmitted).toBe(true);
});

it("shows a returned task title and due date rather than the requested version", () => {
  const receipt = receiptFor({ ...input, slug: "TODOIST_CREATE_TASK", args: { content: "Requested task" }, result: { successful: true, data: { id: "private-task", content: "Saved task", due: { date: "2030-12-06" }, url: "https://tasks.example.test/task" } } });
  expect(receipt.title).toBe("Created “Saved task”");
  expect(receipt.details).toContainEqual({ label: "Due date", value: "2030-12-06" });
  expect(JSON.stringify(receipt)).not.toContain("private-task");
});
it("retains an explicit no-replay warning for an unconfirmed mutation", () => {
  const receipt = receiptFor({ ...input, result: undefined });
  const saved = JSON.parse(receiptHistory(undefined, [receipt]));
  expect(saved.providerWriteUncertain).toBe(true);
  expect(saved.writeOutcomeNote).toContain("Do not automatically repeat");
});
