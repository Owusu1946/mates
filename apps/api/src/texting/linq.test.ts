import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

// A test signing secret in Linq's format: "whsec_" + base64 key (Standard Webhooks, D/guides/webhooks).
const key = Buffer.from("mates-test-signing-key-32-bytes!").toString("base64");
vi.stubEnv("LINQ_WEBHOOK_SECRET", `whsec_${key}`);
vi.stubEnv("LINQ_API_V3_API_KEY", "test");
const { verifiedEvent } = await import("./linq.js");

const body = JSON.stringify({ api_version: "v3", event_type: "message.received", event_id: "evt_1", created_at: new Date().toISOString(), data: { id: "msg_1" } });
function signed(raw: string, at = Math.floor(Date.now() / 1000)) {
  const id = "msg_webhook_1";
  const signature = createHmac("sha256", Buffer.from(key, "base64")).update(`${id}.${at}.${raw}`).digest("base64");
  return { "webhook-id": id, "webhook-timestamp": String(at), "webhook-signature": `v1,${signature}` };
}

describe("Linq webhooks", () => {
  it("accepts an event signed with our secret", () => {
    expect(verifiedEvent(body, signed(body))?.event_type).toBe("message.received");
  });

  it("refuses a forged, altered or stale one", () => {
    expect(verifiedEvent(body, { ...signed(body), "webhook-signature": "v1,AAAA" })).toBeNull();
    expect(verifiedEvent(body.replace("msg_1", "msg_2"), signed(body))).toBeNull();
    expect(verifiedEvent(body, signed(body, Math.floor(Date.now() / 1000) - 3600))).toBeNull();
    expect(verifiedEvent(body, {})).toBeNull();
  });
});
