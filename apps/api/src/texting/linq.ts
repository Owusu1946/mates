import LinqAPIV3, { APIError } from "@linqapp/sdk";
import type { ChatHealth, LineState, Reaction } from "./texting.logic.js";

/**
 * Linq, which carries texts to and from the Mates number (iMessage, then RCS, then SMS), through its
 * official SDK. Every behaviour here follows Linq's docs (D/ = https://docs.linqapp.com/channel/imessage/
 * … /index.md):
 * - Sends name the recipient and never a line (`to`, no `from`): Linq picks the healthy line, reuses
 *   the one the person already texts, and fails over (D/getting-started/best-practices).
 * - A send to someone who opted out with a keyword is refused (403, code 2024) and never retried;
 *   only the one confirmation goes out with `override_optout` (D/error/codes/2xxx/2024).
 * - A line restricted by its reputation refuses sends (2027): the line pauses (D/error).
 * Key and webhook secret: LINQ_API_V3_API_KEY, LINQ_WEBHOOK_SECRET (the SDK reads both).
 */

export const textingConfigured = () => !!process.env.LINQ_API_V3_API_KEY;

let client: LinqAPIV3 | null = null;
const linq = () => (client ??= new LinqAPIV3());

export type SendResult = { ok: true; chatId: string; messageId: string } | { ok: false; reason: "opted_out" | "line_limited" | "failed"; code?: number };

const OPTED_OUT = 2024;
const LINE_LIMITED = 2027;

/** One text to a person: Linq chooses the line. `idempotencyKey` makes a retried send a no-op. */
export async function sendText(to: string, text: string, options: { idempotencyKey?: string; replyTo?: string; overrideOptout?: boolean } = {}): Promise<SendResult> {
  try {
    const sent = await linq().messages.create({
      to: [to],
      message: {
        parts: [{ type: "text", value: text }],
        ...(options.idempotencyKey ? { idempotency_key: options.idempotencyKey.slice(0, 255) } : {}),
        ...(options.replyTo ? { reply_to: { message_id: options.replyTo } } : {}),
      },
      ...(options.overrideOptout ? { override_optout: true } : {}),
    });
    return { ok: true, chatId: sent.chat_id, messageId: sent.message.id };
  } catch (error) {
    if (error instanceof APIError && error.code === OPTED_OUT) return { ok: false, reason: "opted_out", code: OPTED_OUT };
    if (error instanceof APIError && error.code === LINE_LIMITED) return { ok: false, reason: "line_limited", code: LINE_LIMITED };
    console.warn("text_send_failed", { status: error instanceof APIError ? error.status : undefined, code: error instanceof APIError ? error.code : undefined, message: error instanceof Error ? error.message.slice(0, 200) : String(error) });
    return { ok: false, reason: "failed", ...(error instanceof APIError && error.code ? { code: error.code } : {}) };
  }
}

/** A voice note as an iMessage voice bubble, from a public HTTPS URL (D/guides/messaging/voice-memos). */
export const voiceMemo = (chatId: string, url: string) => linq().chats.sendVoicememo(chatId, { voice_memo_url: url }).then(() => true, (error) => {
  console.warn("text_voice_memo_failed", { status: error instanceof APIError ? error.status : undefined, code: error instanceof APIError ? error.code : undefined });
  return false;
});

/** A tapback on the person's text (D/guides/messaging/reactions). */
export const react = (messageId: string, type: Reaction) => linq().messages.addReaction(messageId, { operation: "add", type }).then(() => true, () => false);

/** The typing dots while a mate works; they last about 85s, so keep restarting (D/guides/chats/typing-indicators). */
export const typing = (chatId: string, on: boolean) => (on ? linq().chats.typing.start(chatId) : linq().chats.typing.stop(chatId)).then(() => true, () => false);

/** Read receipt for what they sent. */
export const markRead = (chatId: string) => linq().chats.markAsRead(chatId).then(() => true, () => false);

/** The Mates contact card, offered in the chat; needs one outbound text first (D/guides/chats/share-contact-card). */
export const shareCard = (chatId: string) => linq().chats.shareContactCard(chatId).then(() => true, () => false);

/** A chat's health (D/guides/chats/chat-health); null when it can't be read. */
export async function chatHealth(chatId: string): Promise<ChatHealth | null> {
  try {
    return (await linq().chats.retrieve(chatId)).health_status.status as ChatHealth;
  } catch {
    return null;
  }
}

/** Each line's reputation state, by number (D/guides/phone-numbers/phone-reputation); read `state`, not the legacy `status`. */
export async function lineStates(): Promise<Map<string, LineState>> {
  const { phone_numbers } = await linq().phoneNumbers.list();
  return new Map(phone_numbers.flatMap((line) => (line.reputation?.state ? [[line.phone_number, line.reputation.state as LineState]] : [])));
}

/** The line a new person should text, for onboarding only, never before each send (D/getting-started/best-practices). */
export async function numberForNewPerson(): Promise<string | null> {
  try {
    return (await linq().availableNumber.retrieve()).phone_number;
  } catch (error) {
    console.warn("text_available_number_failed", { message: error instanceof Error ? error.message.slice(0, 200) : String(error) });
    return null;
  }
}

/** A webhook's event, once its signature checks out (Standard Webhooks, D/guides/webhooks); null otherwise. */
export function verifiedEvent(rawBody: string, headers: Record<string, string>) {
  try {
    return linq().webhooks.unwrap(rawBody, { headers });
  } catch {
    return null;
  }
}

/** Downloads an inbound photo or voice note from Linq's CDN. */
export async function download(url: string): Promise<{ bytes: Buffer; contentType: string } | null> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!response?.ok) return null;
  return { bytes: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get("content-type") ?? "application/octet-stream" };
}
