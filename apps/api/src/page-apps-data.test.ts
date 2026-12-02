import { describe, expect, it } from "vitest";
import { appCallAllowed, stringsIn } from "./page-apps-data.js";

const page = { uses: { uses: ["apps" as const], apps: [{ app: "googlecalendar", tools: ["GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_CREATE_EVENT", "GMAIL_FETCH_EMAILS"] }] } };

describe("a live page calling your apps", () => {
  it("runs only a declared tool of that app that reads", () => {
    expect(appCallAllowed(page, "googlecalendar", "GOOGLECALENDAR_EVENTS_LIST")).toBeNull();
    expect(appCallAllowed(page, "googlecalendar", "GOOGLECALENDAR_CREATE_EVENT")).toContain("not change them");
    expect(appCallAllowed(page, "googlecalendar", "GOOGLECALENDAR_FIND_EVENT")).toContain("didn’t ask");
    expect(appCallAllowed(page, "googlecalendar", "GMAIL_FETCH_EMAILS")).toContain("isn’t a googlecalendar tool");
    expect(appCallAllowed(page, "gmail", "GMAIL_FETCH_EMAILS")).toContain("didn’t ask");
    expect(appCallAllowed({ uses: null }, "googlecalendar", "GOOGLECALENDAR_EVENTS_LIST")).toContain("didn’t ask");
  });
});

describe("checking a snapshot before it's public", () => {
  it("reads every string, however deep", () => {
    expect(stringsIn({ week: [{ title: "Dentist", with: { email: "ama@example.com" } }, 3, null], note: "hi" })).toEqual(["Dentist", "ama@example.com", "hi"]);
  });
});
