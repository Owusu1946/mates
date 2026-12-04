/**
 * Texting your mates from Messages (iMessage, RCS, SMS through Linq): the rules, kept pure so each
 * is tested on its own. What's checked against Linq's docs is cited (D/ =
 * https://docs.linqapp.com/channel/imessage/ … /index.md).
 */

/** Phone numbers in E.164 ("+16282822212"); an iMessage email in lower case. */
export function normalizeHandle(raw: string): string {
  const value = raw.trim();
  if (value.includes("@")) return value.toLowerCase();
  const digits = value.replace(/[^\d+]/g, "");
  return digits.startsWith("+") ? digits : `+${digits}`;
}

/**
 * Linq's opt-out keywords (D/guides/chats/chat-health): the whole message, exactly, in these
 * capitals; OPT OUT in any casing, spaced, hyphenated or not. Linq blocks every later send to a
 * keyword sender itself (403, code 2024) until they text again.
 */
const KEYWORDS = new Set(["STOP", "UNSUBSCRIBE", "OPTOUT", "CANCEL", "END", "QUIT"]);
const OPT_OUT = /^\s*opt[\s-]*out\s*$/i;

/** A plain "stop texting me": Linq doesn't block these, so stopping is ours to do. */
const STOP_INTENT = /\b(stop|quit|don'?t|do not|no more)\b.{0,20}\b(texting|texts?|messag(?:e|es|ing)|contacting|writing to)\b.{0,10}\bme\b|\bunsubscribe me\b|\bleave me alone\b|\bremove me\b/i;

export type OptOut = "keyword" | "intent" | null;

/** Whether a text asks to stop: one of Linq's keywords, or said in words. */
export function optOutOf(text: string): OptOut {
  const trimmed = text.trim();
  if (KEYWORDS.has(trimmed) || OPT_OUT.test(trimmed)) return "keyword";
  return STOP_INTENT.test(trimmed) ? "intent" : null;
}

/** `LINK 482913`: the code the app shows, texted from the phone to link it. */
export function linkCodeOf(text: string): string | null {
  return /^\s*link\s+(\d{6})\s*$/i.exec(text)?.[1] ?? null;
}

/** A new six-digit link code. */
export const newLinkCode = (random: () => number = Math.random) => String(100_000 + Math.floor(random() * 900_000));

/** How long a link code works. */
export const LINK_CODE_MS = 10 * 60_000;

export type Reaction = "love" | "like" | "dislike" | "laugh" | "emphasize" | "question";

/**
 * A short reply that a person would answer with a tapback rather than words: thanks gets a heart,
 * "ok" a thumbs up, a laugh a laugh. Anything else gets a real answer.
 */
export function tapbackFor(text: string): Reaction | null {
  const value = text.trim().toLowerCase().replace(/[.!\s]+$/g, "");
  if (!value || value.length > 24) return null;
  if (/^(thanks?( (you|so much|a lot|mate|again))*|thx|ty|tysm|cheers|appreciate it|much appreciated|❤️|♥️|🙏|🫶)$/u.test(value)) return "love";
  if (/^(ok(ay)?|k|kk|cool|great|nice|perfect|got it|sounds good|sure|alright|all good|noted|👍|👌|✅)$/u.test(value)) return "like";
  if (/^(ha(ha)+|lol|lmao|😂|🤣|😆)$/u.test(value)) return "laugh";
  if (/^(wow|whoa|omg|!!+|‼️)$/u.test(value)) return "emphasize";
  return null;
}

/** Markdown from the model as a person would type it: no headings, bold or tables, links as plain URLs. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/\r/g, "")
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```\w*\n?/g, ""))
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_m, a, b) => a ?? b)
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\(([^)]+)\)/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, (_m, label: string, url: string) => (label === url ? url : `${label}: ${url}`))
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/^\|?[\s:-]+\|[\s|:-]*$/gm, "")
    .replace(/\|/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The most bubbles an answer becomes; the last holds the rest. Two keeps replies near Linq's
 * suggested one text in for two out (D/getting-started/best-practices).
 */
const MAX_BUBBLES = 2;
/** Past this, a bubble is split at its paragraphs. */
const BUBBLE_CHARS = 700;

/**
 * An answer as a few texts, the way a person sends them: short ones whole; longer ones split at
 * paragraphs into at most two. Linq allows 10,000 characters a part (D/api/resources/messages/methods/create).
 */
export function toBubbles(markdown: string): string[] {
  const text = plainText(markdown);
  if (!text) return [];
  if (text.length <= BUBBLE_CHARS) return [text];
  const paragraphs = text.split(/\n{2,}/);
  const bubbles: string[] = [];
  for (const paragraph of paragraphs) {
    const last = bubbles.at(-1);
    if (last !== undefined && (last.length + paragraph.length < BUBBLE_CHARS || bubbles.length >= MAX_BUBBLES)) bubbles[bubbles.length - 1] = `${last}\n\n${paragraph}`;
    else bubbles.push(paragraph);
  }
  return bubbles.map((bubble) => bubble.slice(0, 9_000));
}

/** A mate named in a text stays the one you're talking to for this long. */
export const STICKY_MS = 30 * 60_000;

/** Who answers: the mate you named, else the one you named lately, else your lead. */
export function answeringMate<M extends { id: string }>(named: M | null, crew: M[], lead: M, last: { mateId: string | null; at: Date | null }, now: number): M {
  if (named) return named;
  const recent = last.mateId && last.at && now - last.at.getTime() < STICKY_MS ? crew.find((mate) => mate.id === last.mateId) : undefined;
  return recent ?? lead;
}

export type ChatHealth = "HEALTHY" | "AT_RISK" | "CRITICAL" | "OPTED_OUT";
export type LineState = "HEALTHY" | "WATCH" | "NEEDS_ATTENTION" | "DELIVERY_LIMITED";

/**
 * Whether to send to a chat now (D/guides/chats/chat-health, D/guides/phone-numbers/phone-reputation):
 * never to OPTED_OUT, pause a CRITICAL chat or a DELIVERY_LIMITED line; WATCH needs no action.
 * Replies to someone who just texted still go out on AT_RISK and NEEDS_ATTENTION (they're the
 * engagement that recovers a line); texts a mate starts itself are held there.
 */
export function mayText(chat: ChatHealth | null, line: LineState | null, kind: "reply" | "proactive"): boolean {
  if (chat === "OPTED_OUT" || chat === "CRITICAL" || line === "DELIVERY_LIMITED") return false;
  if (kind === "proactive" && (chat === "AT_RISK" || line === "NEEDS_ATTENTION")) return false;
  return true;
}

/** A line's state from phone_number.status_updated: `new_state`, or `new_reputation` when it's missing. */
export function lineStateOf(data: { new_state?: string | null; new_reputation?: string | null }): string | null {
  return data.new_state ?? data.new_reputation ?? null;
}

/** The link-code message's `sms:` link, which opens Messages with it typed. */
export const smsLink = (number: string, code: string) => `sms:${number}&body=${encodeURIComponent(`LINK ${code}`)}`;

/** What someone we can't help yet is told, once a day, with no link (D/getting-started/best-practices). */
export const UNLINKED_NOTICE = "Hi, this is Mates. To text your mates, open the Mates app and go to Settings, then Text your mates.";
export const PLAN_NOTICE = "Texting your mates comes with Mates Pro and Max. You can upgrade in the Mates app, then text me again.";
/** The one reply to an opt-out (sent with override_optout for Linq's keywords, D/error/codes/2xxx/2024). */
export const OPT_OUT_REPLY = "Got it, no more texts from Mates. Text me again any time to turn them back on.";
export const GROUP_NOTICE = "I only work in one-to-one chats. Text me directly instead.";

/** Once a day for a notice to the same sender. */
export const NOTICE_EVERY_MS = 24 * 60 * 60_000;
/** The contact card is shared again about once a day (D/guides/chats/share-contact-card). */
export const CARD_EVERY_MS = 24 * 60 * 60_000;

/** Unprompted texts to one person a day, at most (on top of the app's own per-mate limits). */
export const NUDGES_PER_DAY = 6;
const DAY_MS = 24 * 60 * 60_000;
/**
 * Linq's back-off when someone stops replying (D/guides/chats/chat-health, "How many messages should
 * I send?"): after an unanswered text, wait about a day for one follow-up, a few days for one more,
 * then a few days for a last one that offers a way out, then nothing until they reply.
 */
const WAIT_AFTER_UNANSWERED = [0, DAY_MS, 3 * DAY_MS, 3 * DAY_MS];
export type Nudge = "send" | "last" | "hold";
export function nudgeFor(unanswered: number, lastAt: Date | null, now: number): Nudge {
  if (unanswered <= 0) return "send";
  if (unanswered >= WAIT_AFTER_UNANSWERED.length) return "hold";
  if (lastAt && now - lastAt.getTime() < WAIT_AFTER_UNANSWERED[unanswered]!) return "hold";
  return unanswered === WAIT_AFTER_UNANSWERED.length - 1 ? "last" : "send";
}
export const LAST_NUDGE = "I haven’t heard back, so I’ll hold off on updates by text. Reply any time and they’ll start again, or text STOP to end texts from Mates.";

/** A notice from the app's outbox as one text: the mate's words, and a link when it needs you. */
export function nudgeText(notice: { title: string; body: string }[], options: { prefix: string; link: string | null }) {
  const lines = notice.length === 1
    ? [plainText(notice[0]!.body) || plainText(notice[0]!.title)]
    : [`${notice.length} updates:`, ...notice.map((item) => `• ${plainText(item.title)}: ${plainText(item.body)}`)];
  const text = [`${options.prefix}${lines.join("\n")}`, options.link ? `Open it in Mates:\n${options.link}` : ""].filter(Boolean).join("\n\n");
  return toBubbles(text)[0] ?? "";
}

/** What a mate is told when the person is texting it, so the answer reads like a text and it can react. */
export const TEXTING_NOTE = " They're texting you from Messages on their phone, and your answer goes back as a text. Write the way a friend texts: short, plain sentences, no Markdown, headings, tables or long lists unless they ask. If a person would naturally react to their message with a tapback (good news, thanks, a joke, something surprising), start your answer with exactly one tag: [react:love], [react:like], [react:laugh], [react:emphasize], [react:question] or [react:dislike]. Most messages get none.";

const TAPBACK_TAG = /^\s*\[react:(love|like|dislike|laugh|emphasize|question)\]\s*/;
/**
 * The tapback tag a mate may open its answer with (TEXTING_NOTE), read as the answer streams:
 * "wait" while the text so far could still become a tag, otherwise whether there was one and the
 * text without it.
 */
export function takeTapback(text: string): { state: "wait" } | { state: "done"; reaction: Reaction | null; text: string } {
  const tag = TAPBACK_TAG.exec(text);
  if (tag) return { state: "done", reaction: tag[1] as Reaction, text: text.slice(tag[0].length) };
  const start = text.trimStart();
  if ("[react:".startsWith(start) || /^\[react:[a-z]*$/.test(start)) return { state: "wait" };
  return { state: "done", reaction: null, text };
}
