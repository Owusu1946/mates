/**
 * One-time setup for texting your mates (src/texting/), following Linq's docs:
 * - the "Mates" contact card on each line, created once (later changes use PATCH), with the app icon
 *   when TEXTING_CARD_IMAGE_URL is set (square, at least 200×200; D/guides/resources/faq);
 * - the webhook subscription to this API, pinned to payload version 2026-02-03, for the events the
 *   channel handles. Linq shows the signing secret only once: put it in LINQ_WEBHOOK_SECRET on the
 *   API and the worker.
 *   pnpm exec tsx scripts/texting-setup.ts [https://your-api]
 * Safe to run again: an existing card or subscription is left as it is.
 */
import "../src/load-env.js";
import LinqAPIV3 from "@linqapp/sdk";

const linq = new LinqAPIV3();
const api = (process.argv[2] ?? process.env.API_PUBLIC_URL ?? "https://mates-production.up.railway.app").replace(/\/$/, "");
const target = `${api}/v1/texting/webhook?version=2026-02-03`;

const { phone_numbers } = await linq.phoneNumbers.list();
const { contact_cards } = await linq.contactCard.retrieve();
for (const line of phone_numbers) {
  const card = contact_cards.find((existing) => existing.phone_number === line.phone_number);
  console.log(`Line ${line.phone_number}: ${line.line_type}, ${line.line_status}, reputation ${line.reputation?.state ?? "unknown"}`);
  if (card) {
    console.log(`  Contact card already set: ${card.first_name}${card.is_active ? "" : " (not active yet)"}`);
    continue;
  }
  if (line.line_type !== "iMessage") {
    console.log("  Not an iMessage line: contact cards only work on iMessage.");
    continue;
  }
  const image = process.env.TEXTING_CARD_IMAGE_URL;
  await linq.contactCard.create({ phone_number: line.phone_number, first_name: "Mates", ...(image ? { image_url: image } : {}) });
  console.log(`  Contact card created: Mates${image ? " with the app icon" : " (set TEXTING_CARD_IMAGE_URL to add the icon)"}`);
}

const { subscriptions } = await linq.webhookSubscriptions.list();
const existing = subscriptions.find((subscription) => subscription.target_url === target);
if (existing) {
  console.log(`Webhook already subscribed: ${target}`);
} else {
  const created = await linq.webhookSubscriptions.create({ target_url: target, subscribed_events: ["message.received", "phone_number.status_updated"] });
  console.log(`Webhook subscribed: ${target}`);
  console.log("Signing secret (shown once): set it as LINQ_WEBHOOK_SECRET on the API and the worker:");
  console.log(`  ${created.signing_secret}`);
}
