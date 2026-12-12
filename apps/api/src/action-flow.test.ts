import { describe, expect, it } from "vitest";
import { cleanArguments, undoFor } from "./action-policy.js";
describe("action policy", () => {
  it("strips the empty values that made the first calendar attempt fail", () => {
    expect(
      cleanArguments({ summary: "Q4 budget review", start_date: "", end_date: "", recurrence: [], birthdayProperties: {}, create_meeting_room: true, event_duration_hour: 0, nested: { a: "", b: 1 } }),
    ).toEqual({ summary: "Q4 budget review", create_meeting_room: true, event_duration_hour: 0, nested: { b: 1 } });
  });

  it("knows how to undo what it does without asking", () => {
    expect(undoFor("GOOGLECALENDAR_CREATE_EVENT", {}, { data: { response_data: { id: "evt123", hangoutLink: "https://meet.google.com/x" } } })).toEqual({
      tool_slug: "GOOGLECALENDAR_DELETE_EVENT",
      arguments: { event_id: "evt123", calendar_id: "primary", send_updates: "all" },
    });
    expect(undoFor("GMAIL_SEND_EMAIL", {}, { id: "m1" })).toBeNull();
  });
});
