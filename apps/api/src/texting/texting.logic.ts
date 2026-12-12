export function normalizeHandle(raw: string): string {
  const value = raw.trim();
  if (value.includes("@")) return value.toLowerCase();
  const digits = value.replace(/[^\d+]/g, "");
  return digits.startsWith("+") ? digits : `+${digits}`;
}

const KEYWORDS = new Set(["STOP", "UNSUBSCRIBE", "OPTOUT", "CANCEL", "END", "QUIT"]);
const OPT_OUT = /^\s*opt[\s-]*out\s*$/i;

const STOP_INTENT = /\b(stop|quit|don'?t|do not|no more)\b.{0,20}\b(texting|texts?|messag(?:e|es|ing)|contacting|writing to)\b.{0,10}\bme\b|\bunsubscribe me\b|\bleave me alone\b|\bremove me\b/i;

export type OptOut = "keyword" | "intent" | null;

export function optOutOf(text: string): OptOut {
  const trimmed = text.trim();
  if (KEYWORDS.has(trimmed) || OPT_OUT.test(trimmed)) return "keyword";
  return STOP_INTENT.test(trimmed) ? "intent" : null;
}

export function linkCodeOf(text: string): string | null {
  return /^\s*link\s+(\d{6})\s*$/i.exec(text)?.[1] ?? null;
}

export const newLinkCode = (random: () => number = Math.random) => String(100_000 + Math.floor(random() * 900_000));

export const LINK_CODE_MS = 10 * 60_000;

export type Reaction = "love" | "like" | "dislike" | "laugh" | "emphasize" | "question";

export function tapbackFor(text: string): Reaction | null {
  const value = text.trim().toLowerCase().replace(/[.!\s]+$/g, "");
  if (!value || value.length > 24) return null;
  if (/^(thanks?( (you|so much|a lot|mate|again))*|thx|ty|tysm|cheers|appreciate it|much appreciated|❤️|♥️|🙏|🫶)$/u.test(value)) return "love";
  if (/^(ok(ay)?|k|kk|cool|great|nice|perfect|got it|sounds good|sure|alright|all good|noted|👍|👌|✅)$/u.test(value)) return "like";
  if (/^(ha(ha)+|lol|lmao|😂|🤣|😆)$/u.test(value)) return "laugh";
  if (/^(wow|whoa|omg|!!+|‼️)$/u.test(value)) return "emphasize";
  return null;
}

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

const MAX_BUBBLES = 2;
const BUBBLE_CHARS = 700;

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

export const STICKY_MS = 30 * 60_000;

export function answeringMate<M extends { id: string }>(named: M | null, crew: M[], lead: M, last: { mateId: string | null; at: Date | null }, now: number): M {
  if (named) return named;
  const recent = last.mateId && last.at && now - last.at.getTime() < STICKY_MS ? crew.find((mate) => mate.id === last.mateId) : undefined;
  return recent ?? lead;
}

export type ChatHealth = "HEALTHY" | "AT_RISK" | "CRITICAL" | "OPTED_OUT";
export type LineState = "HEALTHY" | "WATCH" | "NEEDS_ATTENTION" | "DELIVERY_LIMITED";

export function mayText(chat: ChatHealth | null, line: LineState | null, kind: "reply" | "proactive"): boolean {
  if (chat === "OPTED_OUT" || chat === "CRITICAL" || line === "DELIVERY_LIMITED") return false;
  if (kind === "proactive" && (chat === "AT_RISK" || line === "NEEDS_ATTENTION")) return false;
  return true;
}

export function lineStateOf(data: { new_state?: string | null; new_reputation?: string | null }): string | null {
  return data.new_state ?? data.new_reputation ?? null;
}

export const smsLink = (number: string, code: string) => `sms:${number}&body=${encodeURIComponent(`LINK ${code}`)}`;

export const UNLINKED_NOTICE = "Hi, this is Mates. To text your mates, open the Mates app and go to Settings, then Text your mates.";
export const PLAN_NOTICE = "Texting your mates comes with Mates Pro and Max. You can upgrade in the Mates app, then text me again.";
export const OPT_OUT_REPLY = "Got it, no more texts from Mates. Text me again any time to turn them back on.";
export const GROUP_NOTICE = "I only work in one-to-one chats. Text me directly instead.";

export const NOTICE_EVERY_MS = 24 * 60 * 60_000;
export const CARD_EVERY_MS = 24 * 60 * 60_000;

export const NUDGES_PER_DAY = 6;
const DAY_MS = 24 * 60 * 60_000;
const WAIT_AFTER_UNANSWERED = [0, DAY_MS, 3 * DAY_MS, 3 * DAY_MS];
export type Nudge = "send" | "last" | "hold";
export function nudgeFor(unanswered: number, lastAt: Date | null, now: number): Nudge {
  if (unanswered <= 0) return "send";
  if (unanswered >= WAIT_AFTER_UNANSWERED.length) return "hold";
  if (lastAt && now - lastAt.getTime() < WAIT_AFTER_UNANSWERED[unanswered]!) return "hold";
  return unanswered === WAIT_AFTER_UNANSWERED.length - 1 ? "last" : "send";
}
export const LAST_NUDGE = "I haven’t heard back, so I’ll hold off on updates by text. Reply any time and they’ll start again, or text STOP to end texts from Mates.";

export function nudgeText(notice: { title: string; body: string }[], options: { prefix: string; link: string | null }) {
  const lines = notice.length === 1
    ? [plainText(notice[0]!.body) || plainText(notice[0]!.title)]
    : [`${notice.length} updates:`, ...notice.map((item) => `• ${plainText(item.title)}: ${plainText(item.body)}`)];
  const text = [`${options.prefix}${lines.join("\n")}`, options.link ? `Open it in Mates:\n${options.link}` : ""].filter(Boolean).join("\n\n");
  return toBubbles(text)[0] ?? "";
}

export const TEXTING_NOTE = " They're texting you from Messages on their phone, and your answer goes back as a text. Write the way a friend texts: short, plain sentences, no Markdown, headings, tables or long lists unless they ask. If a person would naturally react to their message with a tapback (good news, thanks, a joke, something surprising), start your answer with exactly one tag: [react:love], [react:like], [react:laugh], [react:emphasize], [react:question] or [react:dislike]. Most messages get none.";

const TAPBACK_TAG = /^\s*\[react:(love|like|dislike|laugh|emphasize|question)\]\s*/;
export function takeTapback(text: string): { state: "wait" } | { state: "done"; reaction: Reaction | null; text: string } {
  const tag = TAPBACK_TAG.exec(text);
  if (tag) return { state: "done", reaction: tag[1] as Reaction, text: text.slice(tag[0].length) };
  const start = text.trimStart();
  if ("[react:".startsWith(start) || /^\[react:[a-z]*$/.test(start)) return { state: "wait" };
  return { state: "done", reaction: null, text };
}
