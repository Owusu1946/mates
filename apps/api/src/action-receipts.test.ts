import { describe, expect, it } from "vitest";
import { actionConfirmation, actionResultAt, appActionReceipt, reminderReceipt, receiptResourceIdentifiers, receiptHistory } from "./action-receipts.js";
const input = { id: "action1", slug: "GOOGLECALENDAR_CREATE_EVENT", args: { summary: "Requested name", start_datetime: "2026-12-06T09:00:00Z", attendees: ["requested@example.test"] } };

describe("confirmed action receipts", () => {
  it("uses returned event facts instead of repeating the proposed plan", () => {
    const receipt = appActionReceipt({ ...input, result: { successful: true, data: { id: "private-event-id", summary: "Saved name", start: { dateTime: "2026-12-06T10:00:00Z", timeZone: "Africa/Accra" }, end: { dateTime: "2026-12-06T11:00:00Z" }, attendees: [{ email: "actual@example.test" }], htmlLink: "https://calendar.google.com/event" } } });
    expect(receipt).toMatchObject({ status: "done", verification: "confirmed", title: "Created “Saved name”" });
    expect(receipt.details).toContainEqual({ label: "Guests", value: "actual@example.test" });
    expect(receipt.details.find(d => d.label === "When")?.value).toContain("10:00");
    expect(JSON.stringify(receipt)).not.toContain("private-event-id");
    expect(receipt.links).toEqual([{ label: "Open in Calendar", url: "https://calendar.google.com/event" }]);
  });
  it("labels request-only fields and does not invent a Meet link or recipients", () => {
    const receipt = appActionReceipt({ ...input, args: { ...input.args, create_meeting_room: true }, result: { successful: true, data: { id: "event" } } });
    expect(receipt.details).toContainEqual({ label: "Requested title", value: "Requested name" });
    expect(receipt.details.some(d => d.label === "When" || d.label === "Guests")).toBe(false);
    expect(receipt.links).toEqual([]);
  });
  it.each([undefined, {}, { data: { id: "id" } }, { successful: false, data: { htmlLink: "https://fake.test" } }, { successful: true, data: { response_data: { successful: false } } }])("does not claim an unconfirmed or failed mutation succeeded: %o", result => {
    const receipt = appActionReceipt({ ...input, result });
    expect(receipt.status).toBe("failed");
    expect(receipt.links).toBeUndefined();
    expect(receipt.undo).toBeUndefined();
  });
  it("keeps sharing recipients and access level from the response", () => {
    const receipt = appActionReceipt({ ...input, slug: "GOOGLEDRIVE_CREATE_PERMISSION", args: { role: "writer" }, result: { successful: true, data: { emailAddress: "ama@example.test", role: "reader" } } });
    expect(receipt.details).toEqual([{ label: "To", value: "ama@example.test" }, { label: "Access", value: "Can view" }]);
  });
  it("does not attach a sibling's confirmation to a missing/mismatched action", () => {
    const result = { successful: false, data: { results: [{ tool_slug: "GMAIL_SEND_EMAIL", successful: true, data: { id: "sent" } }, { tool_slug: "GOOGLECALENDAR_CREATE_EVENT", successful: false }] } };
    expect(actionConfirmation(actionResultAt(result, ["GMAIL_SEND_EMAIL", "GOOGLECALENDAR_CREATE_EVENT"], 0))).toBe("confirmed");
    expect(actionConfirmation(actionResultAt(result, ["GMAIL_SEND_EMAIL", "GOOGLECALENDAR_CREATE_EVENT"], 1))).toBe("failed");
    expect(actionResultAt(result, ["GOOGLECALENDAR_CREATE_EVENT", "GMAIL_SEND_EMAIL"], 0)).toBeUndefined();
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
  const receipt = appActionReceipt({ ...input, result: { successful: true, data: { summary: "Trip", start: { date: "2030-12-06" }, end: { date: "2030-12-08" } } } });
  expect(receipt.details).toContainEqual({ label: "Date", value: "2030-12-06 – 2030-12-07" });
  expect(receipt.details).toContainEqual({ label: "All day", value: "Yes" });
});

it("never uses a nested attendee ID or a wrapper ID for Undo", () => {
  expect(receiptResourceIdentifiers({ successful: true, id: "wrapper" })).toEqual({});
  expect(receiptResourceIdentifiers({ successful: true, data: { attendees: [{ id: "person" }] } })).toEqual({});
  expect(receiptResourceIdentifiers({ successful: true, data: { id: "event", attendees: [{ id: "person" }] } })).toEqual({ id: "event" });
});
it("retains receipts and approval fields when a raw response is oversized", () => {
  const receipt = appActionReceipt({ ...input, result: { successful: true, data: { id: "event" } } });
  const saved = JSON.parse(receiptHistory({ data: "x".repeat(100_000) }, [receipt], { approvedKeys: ["local-grant"] }));
  expect(saved.providerReceipts).toEqual([receipt]);
  expect(saved.approvedKeys).toEqual(["local-grant"]);
  expect(saved.resultOmitted).toBe(true);
});

it("shows a returned task title and due date rather than the requested version", () => {
  const receipt = appActionReceipt({ ...input, slug: "TODOIST_CREATE_TASK", args: { content: "Requested task" }, result: { successful: true, data: { id: "private-task", content: "Saved task", due: { date: "2030-12-06" }, url: "https://tasks.example.test/task" } } });
  expect(receipt.title).toBe("Created “Saved task”");
  expect(receipt.details).toContainEqual({ label: "Due date", value: "2030-12-06" });
  expect(JSON.stringify(receipt)).not.toContain("private-task");
});
it("retains an explicit no-replay warning for an unconfirmed mutation", () => {
  const receipt = appActionReceipt({ ...input, result: undefined });
  const saved = JSON.parse(receiptHistory(undefined, [receipt]));
  expect(saved.providerWriteUncertain).toBe(true);
  expect(saved.writeOutcomeNote).toContain("Do not automatically repeat");
});
