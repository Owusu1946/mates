import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { saveAttachment } from "../attachments.js";
import { getDb } from "../db/client.js";
import { delegations, mates, textEvents, textLines, textLinkCodes, textLinks, textNotices, textQueue, textRuns } from "../db/schema.js";
import { submitRun } from "../durable-runs.js";
import { ensureDefaultMate, mateChatId } from "../mates.js";
import { answerText, waitingCard } from "../slack-delivery.js";
import { pickMate, turnsFor } from "../slack-events.js";
import { keytermsFor, transcribe, transcriptionConfigured } from "../transcription.js";
import { userPlan } from "../usage/gate.js";
import { canText } from "../usage/plans.js";
import { perMinute } from "../usage/prices.js";
import { recordUsage } from "../usage/record.js";
import { voiceConfigured, VOICE_CHARS, voiceNoteUrl } from "./voice.js";
import { chatHealth, download, lineStates, markRead, numberForNewPerson, react, sendText, voiceMemo, shareCard, textingConfigured, typing } from "./linq.js";
import {
  answeringMate, CARD_EVERY_MS, GROUP_NOTICE, LAST_NUDGE, nudgeFor, NUDGES_PER_DAY, nudgeText, LINK_CODE_MS, linkCodeOf, lineStateOf, mayText, newLinkCode, normalizeHandle, NOTICE_EVERY_MS, OPT_OUT_REPLY,
  optOutOf, plainText, PLAN_NOTICE, smsLink, tapbackFor, toBubbles, UNLINKED_NOTICE, type LineState,
} from "./texting.logic.js";

/**
 * Texting your mates from Messages: the Mates number, through Linq (./linq.ts). A text from a linked
 * phone becomes a run in a mate's own chat (so Messages and the app share one conversation), and the
 * answer goes back as a few texts, the Slack channel's way (slack-events.ts, slack-delivery.ts).
 * Someone not linked, or not on Pro or Max, is told once a day how, with no link and no model call.
 * Opting out is honoured at once; Linq's health and reputation decide whether anything is sent.
 */

const DONE = ["completed", "failed", "cancelled", "waiting"];
const MAX_ATTEMPTS = 5;
/** The typing dots last about 85s, so they're restarted while the mate works, for this long at most. */
const TYPING_EVERY_MS = 55_000;
const TYPING_FOR_MS = 5 * 60_000;

type Ask = { handle: string; chatId: string; messageId: string; userId: string; mateId: string; text: string; attachments: { id: string }[]; voice?: boolean };

const publicUrl = () => (process.env.API_PUBLIC_URL ?? "https://mates-production.up.railway.app").replace(/\/$/, "");
/** Opens the app at a chat (the page redirects to mates://). */
export const openChatLink = (chatId: string) => `${publicUrl()}/v1/texting/open?chat=${encodeURIComponent(chatId)}`;

/** Each event or message once: Linq delivers at least once (D/guides/webhooks). */
async function firstTime(ids: string[]) {
  const inserted = await getDb().insert(textEvents).values(ids.map((id) => ({ id }))).onConflictDoNothing().returning({ id: textEvents.id });
  return inserted.length === ids.length;
}

/** A notice to someone we can't help yet, at most once a day each. */
async function noticeOnce(handle: string, kind: "unlinked" | "plan", text: string) {
  const [last] = await getDb().select().from(textNotices).where(and(eq(textNotices.handle, handle), eq(textNotices.kind, kind)));
  if (last && Date.now() - last.sentAt.getTime() < NOTICE_EVERY_MS) return;
  await getDb().insert(textNotices).values({ handle, kind, sentAt: new Date() }).onConflictDoUpdate({ target: [textNotices.handle, textNotices.kind], set: { sentAt: new Date() } });
  await sendText(handle, text);
}

const busy = async (chatId: string) => (await getDb().select({ id: delegations.id }).from(delegations).where(and(eq(delegations.chatId, chatId), inArray(delegations.status, ["queued", "running"]))).limit(1)).length > 0;

/** Keeps the typing dots up while the mate works, until its answer is sent. */
function keepTyping(chatId: string, delegationId: string) {
  const started = Date.now();
  const timer = setInterval(() => {
    void (async () => {
      const [run] = await getDb().select({ deliveredAt: textRuns.deliveredAt }).from(textRuns).where(eq(textRuns.delegationId, delegationId)).catch(() => []);
      if (run?.deliveredAt || Date.now() - started > TYPING_FOR_MS) return clearInterval(timer);
      await typing(chatId, true);
    })();
  }, TYPING_EVERY_MS);
  timer.unref?.();
}

/** Photos become attachments the mate sees; a voice note becomes its words. */
async function readParts(userId: string, parts: unknown[], mateNames: string[]) {
  const attachments: { id: string }[] = [];
  const spoken: string[] = [];
  for (const part of parts.slice(0, 6) as { type?: string; url?: string; mime_type?: string; filename?: string }[]) {
    if (part.type !== "media" || !part.url) continue;
    const file = await download(part.url);
    if (!file) continue;
    const type = part.mime_type ?? file.contentType;
    if (type.startsWith("audio/") && transcriptionConfigured()) {
      const words = await transcribe(new Uint8Array(file.bytes).buffer, { contentType: type, keyterms: keytermsFor(mateNames) }).catch(() => "");
      if (words.trim()) spoken.push(words.trim());
      // Its length from its size, as the app's own recordings are charged (about 32 kbps speech).
      const seconds = Math.max(1, Math.round((file.bytes.length * 8) / 32_000));
      void recordUsage({ userId, source: "transcribe", provider: "deepgram", seconds, costMicros: perMinute("TRANSCRIBE_MINUTE", seconds), estimated: true }).catch(() => undefined);
    } else if (type.startsWith("image/") && file.bytes.length <= 4 * 1024 * 1024) {
      const saved = await saveAttachment(userId, { name: part.filename || "photo.jpg", contentType: type, bytes: file.bytes });
      attachments.push({ id: saved.id });
    }
  }
  return { attachments, spoken };
}

/** Starts the mate on a text, or queues it behind what the mate is already doing. */
async function startAsk(ask: Ask, { fromQueue = false } = {}): Promise<"started" | "busy"> {
  const chatId = mateChatId(ask.mateId);
  if (await busy(chatId)) {
    if (!fromQueue) {
      await getDb().insert(textQueue).values({ clerkUserId: ask.userId, mateId: ask.mateId, ask });
      await sendText(ask.handle, "Got it. I’ll get to this as soon as I finish what I’m on.", { idempotencyKey: `queued:${ask.messageId}` });
    }
    return "busy";
  }
  await typing(ask.chatId, true);
  const run = await submitRun(ask.userId, {
    chatId,
    requestKey: `text:${ask.messageId}`.slice(0, 160),
    assistantMessageId: `text_a_${ask.messageId}`.slice(0, 120),
    parentId: `text_u_${ask.messageId}`.slice(0, 120),
    messages: await turnsFor(ask.userId, chatId, ask.text || "Please look at what I sent.", ask.attachments),
  });
  await getDb().insert(textRuns).values({ delegationId: run.id, clerkUserId: ask.userId, handle: ask.handle, chatId: ask.chatId, mateId: ask.mateId, messageId: ask.messageId, voice: ask.voice ?? false }).onConflictDoNothing();
  keepTyping(ask.chatId, run.id);
  return "started";
}

/** A text to the Mates number (Linq's message.received). */
export async function handleIncomingText(event: { event_id: string; data: { id: string; direction: string; chat: { id: string; is_group: boolean }; sender_handle: { handle: string }; parts: unknown[] } }) {
  const { data } = event;
  if (data.direction !== "inbound") return;
  if (!(await firstTime([`event:${event.event_id}`, `message:${data.id}`]))) return;
  const handle = normalizeHandle(data.sender_handle.handle);
  const text = (data.parts as { type?: string; value?: string }[]).filter((part) => part.type === "text").map((part) => part.value ?? "").join("\n").trim();
  const [link] = await getDb().select().from(textLinks).where(eq(textLinks.handle, handle));

  // Mates are one-to-one; groups aren't answered (and aren't on every Linq plan).
  if (data.chat.is_group) return void console.info("text_group_ignored", { chat: data.chat.id });

  // Stopping comes first, whoever is asking. Linq blocks its keywords itself; one confirmation may still go (override).
  const optOut = optOutOf(text);
  if (optOut) {
    if (link) await getDb().update(textLinks).set({ optedOutAt: new Date() }).where(eq(textLinks.handle, handle));
    await sendText(handle, OPT_OUT_REPLY, { overrideOptout: optOut === "keyword", idempotencyKey: `optout:${data.id}` });
    return;
  }

  const code = linkCodeOf(text);
  if (code) return void (await linkWithCode(handle, data.chat.id, code));

  if (!link) return void (await noticeOnce(handle, "unlinked", UNLINKED_NOTICE));
  if (!canText(await userPlan(link.clerkUserId))) return void (await noticeOnce(handle, "plan", PLAN_NOTICE));

  // Texting again after stopping turns it back on (Linq clears its own block the same way), and a
  // reply resets the back-off on texts the mates send first.
  if (link.optedOutAt || link.chatId !== data.chat.id || link.nudgesUnanswered)
    await getDb().update(textLinks).set({ optedOutAt: null, chatId: data.chat.id, nudgesUnanswered: 0 }).where(eq(textLinks.handle, handle));
  await markRead(data.chat.id);

  const hasMedia = (data.parts as { type?: string }[]).some((part) => part.type === "media");
  // "Thanks" or "ok" gets a tapback, as a person would, rather than another message.
  const tapback = !hasMedia ? tapbackFor(text) : null;
  if (tapback) return void (await react(data.id, tapback));

  const lead = await ensureDefaultMate(link.clerkUserId);
  const crew = await getDb().select().from(mates).where(eq(mates.clerkUserId, link.clerkUserId));
  const picked = pickMate(text, crew);
  const mate = answeringMate(picked.mate, crew, lead, { mateId: link.lastMateId, at: link.lastMateAt }, Date.now());
  if (picked.mate) await getDb().update(textLinks).set({ lastMateId: mate.id, lastMateAt: new Date() }).where(eq(textLinks.handle, handle));
  else if (mate.id === link.lastMateId) await getDb().update(textLinks).set({ lastMateAt: new Date() }).where(eq(textLinks.handle, handle));

  const { attachments, spoken } = await readParts(link.clerkUserId, data.parts, crew.map((m) => m.name));
  const words = [picked.mate ? picked.task : text, ...spoken].filter(Boolean).join("\n\n");
  if (!words && !attachments.length) return;
  try {
    await startAsk({ handle, chatId: data.chat.id, messageId: data.id, userId: link.clerkUserId, mateId: mate.id, text: words, attachments, voice: spoken.length > 0 });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn("text_ask_failed", { message: reason.slice(0, 200) });
    await typing(data.chat.id, false);
    const reply = reason === "RUN_ALREADY_ACTIVE" ? "I’m still on your last one. Text me again in a moment." : reason.includes("usage") ? "You’ve reached your usage limit for now. It resets soon; you can check in the Mates app." : "Something went wrong on my side. Try again in a moment.";
    await sendText(handle, reply, { idempotencyKey: `failed:${data.id}` });
  }
}

/** `LINK 482913` from a phone: links it to the account that made the code. */
async function linkWithCode(handle: string, chatId: string, code: string) {
  const [claimed] = await getDb().update(textLinkCodes).set({ usedAt: new Date() })
    .where(and(eq(textLinkCodes.code, code), isNull(textLinkCodes.usedAt), gt(textLinkCodes.expiresAt, new Date()))).returning();
  if (!claimed) return void (await sendText(handle, "That code didn’t work. It may have expired: get a new one in the Mates app, under Settings, then Text your mates."));
  await getDb().insert(textLinks).values({ handle, clerkUserId: claimed.clerkUserId, chatId })
    .onConflictDoUpdate({ target: textLinks.handle, set: { clerkUserId: claimed.clerkUserId, chatId, linkedAt: new Date(), optedOutAt: null, lastMateId: null, lastMateAt: null } });
  const lead = await ensureDefaultMate(claimed.clerkUserId);
  const sent = await sendText(handle, `You’re all set. It’s ${lead.name}. Text me anything, like you would in the app.`, { idempotencyKey: `linked:${code}` });
  // The card needs an outbound text in the chat first (D/guides/chats/share-contact-card).
  if (sent.ok && (await shareCard(sent.chatId))) await getDb().update(textLinks).set({ cardSharedAt: new Date() }).where(eq(textLinks.handle, handle));
}

/** A code for the app to show (POST /v1/texting/code), with the number to text, from Linq's onboarding pick. */
export async function newCodeFor(userId: string) {
  const code = newLinkCode();
  await getDb().insert(textLinkCodes).values({ code, clerkUserId: userId, expiresAt: new Date(Date.now() + LINK_CODE_MS) });
  const number = (await numberForNewPerson()) ?? process.env.TEXTING_NUMBER ?? null;
  return number ? { code, number, smsUrl: smsLink(number, code), expiresInSeconds: LINK_CODE_MS / 1000 } : null;
}

/** The phones linked to an account. */
export const linksOf = (userId: string) =>
  getDb().select({ handle: textLinks.handle, linkedAt: textLinks.linkedAt, optedOut: sql<boolean>`${textLinks.optedOutAt} IS NOT NULL` }).from(textLinks).where(eq(textLinks.clerkUserId, userId));

export async function unlink(userId: string, handle: string) {
  const removed = await getDb().delete(textLinks).where(and(eq(textLinks.clerkUserId, userId), eq(textLinks.handle, normalizeHandle(handle)))).returning({ handle: textLinks.handle });
  return removed.length > 0;
}

/** Linq's phone_number.status_updated: keeps each line's state (D/guides/phone-numbers/phone-reputation). */
export async function handleLineUpdate(data: { phone_number: string; new_state?: string | null; new_reputation?: string | null; reason_codes?: string[] | null }) {
  const state = lineStateOf(data);
  if (!state) return;
  console.info("text_line_state", { line: data.phone_number, state, reasons: data.reason_codes ?? [] });
  await getDb().insert(textLines).values({ phoneNumber: data.phone_number, state, reasonCodes: data.reason_codes ?? [] })
    .onConflictDoUpdate({ target: textLines.phoneNumber, set: { state, reasonCodes: data.reason_codes ?? [], updatedAt: new Date() } });
}

/** The worst line state we know of: with one line, that's the Mates number's. */
async function worstLine(): Promise<LineState | null> {
  const rows = await getDb().select({ state: textLines.state }).from(textLines);
  const known = rows.map((row) => row.state);
  if (!known.length) {
    const live = await lineStates().catch(() => new Map<string, LineState>());
    known.push(...live.values());
  }
  for (const state of ["DELIVERY_LIMITED", "NEEDS_ATTENTION", "WATCH", "HEALTHY"] as LineState[]) if (known.includes(state)) return state;
  return null;
}

/** What a finished run says back, as texts. */
export function replyTexts(run: { status: string; content: Record<string, unknown>[] }, chatId: string, prefix: string) {
  if (run.status === "cancelled") return [];
  if (run.status === "failed") return [`${prefix}Sorry, I couldn’t finish that. Try again in a moment?`];
  const texts = toBubbles(answerText(run.content));
  const card = run.status === "waiting" ? waitingCard(run.content) : undefined;
  // Approvals, sign-ins, pages and the computer are done in the app; the last text says what and
  // links there, so a reply stays at two texts at most.
  if (card) {
    const pointer = `${card.label}. Open it in Mates:
${openChatLink(chatId)}`;
    if (texts.length) texts[texts.length - 1] = `${texts.at(-1)}

${pointer}`;
    else texts.push(pointer);
  }
  if (prefix && texts.length) texts[0] = `${prefix}${texts[0]}`;
  return texts;
}

/** Sends the answers of finished text runs back (called where Slack's are, as runs end). */
export async function deliverTexts() {
  const due = await getDb().select({ text: textRuns, run: delegations }).from(textRuns)
    .innerJoin(delegations, eq(textRuns.delegationId, delegations.id))
    .where(and(isNull(textRuns.deliveredAt), lt(textRuns.attempts, MAX_ATTEMPTS), inArray(delegations.status, DONE))).limit(25);
  if (!due.length) return;
  const line = await worstLine();
  for (const { text, run } of due) {
    const mark = (status: string) => getDb().update(textRuns).set({ deliveredAt: new Date(), deliveredStatus: status }).where(eq(textRuns.delegationId, text.delegationId));
    try {
      await typing(text.chatId, false);
      const [link] = await getDb().select().from(textLinks).where(eq(textLinks.handle, text.handle));
      if (!link || link.clerkUserId !== text.clerkUserId) { await mark("unlinked"); continue; }
      if (link.optedOutAt) { await mark("opted_out"); continue; }
      if (!mayText(await chatHealth(text.chatId), line, "reply")) { await mark(line === "DELIVERY_LIMITED" ? "line_limited" : "paused"); continue; }
      const lead = await ensureDefaultMate(text.clerkUserId);
      const [mate] = await getDb().select({ name: mates.name }).from(mates).where(eq(mates.id, text.mateId));
      const prefix = mate && text.mateId !== lead.id ? `${mate.name}: ` : "";
      // Asked by voice note: a short, finished answer goes back as one, in the mate's voice.
      if (text.voice && run.status === "completed" && voiceConfigured()) {
        const spoken = plainText(answerText(run.content));
        const url = spoken && spoken.length <= VOICE_CHARS && !/https?:\/\//.test(spoken) ? await voiceNoteUrl(text.clerkUserId, text.mateId, spoken, publicUrl()) : null;
        if (url && (await voiceMemo(text.chatId, url))) { await mark(run.status); continue; }
      }
      const texts = replyTexts(run, mateChatId(text.mateId), prefix);
      // When they've texted something else since, the answer is threaded to the text it answers,
      // as a person replies inline; otherwise it simply follows.
      const [newer] = await getDb().select({ id: textRuns.delegationId }).from(textRuns)
        .where(and(eq(textRuns.handle, text.handle), gt(textRuns.createdAt, text.createdAt))).limit(1);
      const [queued] = newer ? [] : await getDb().select({ id: textQueue.id }).from(textQueue)
        .where(and(eq(textQueue.clerkUserId, text.clerkUserId), gt(textQueue.createdAt, text.createdAt))).limit(1);
      const replyTo = newer || queued ? text.messageId : undefined;
      let stopped: string | null = null;
      for (const [index, body] of texts.entries()) {
        const sent = await sendText(text.handle, body, { idempotencyKey: `${text.delegationId}:${index}`, ...(index === 0 && replyTo ? { replyTo } : {}) });
        if (!sent.ok && sent.reason !== "failed") { stopped = sent.reason; break; }
        if (!sent.ok) throw new Error("send failed");
      }
      await mark(stopped ?? run.status);
      // The Mates card again about once a day, as Linq suggests (there's no telling if it was saved).
      if (!stopped && texts.length && (!link.cardSharedAt || Date.now() - link.cardSharedAt.getTime() > CARD_EVERY_MS) && (await shareCard(text.chatId)))
        await getDb().update(textLinks).set({ cardSharedAt: new Date() }).where(eq(textLinks.handle, text.handle));
    } catch (error) {
      console.warn("text_delivery_failed", { id: text.delegationId, message: error instanceof Error ? error.message : String(error) });
      await getDb().update(textRuns).set({ attempts: text.attempts + 1 }).where(eq(textRuns.delegationId, text.delegationId));
    }
  }
  await drainTextQueue().catch((error) => console.warn("text_queue_drain_failed", { message: error instanceof Error ? error.message : String(error) }));
}

/** Starts queued texts whose mate is free again, oldest first, one per mate. */
export async function drainTextQueue() {
  const waiting = await getDb().select().from(textQueue).orderBy(asc(textQueue.createdAt)).limit(50);
  const started = new Set<string>();
  for (const queued of waiting) {
    if (started.has(queued.mateId)) continue;
    started.add(queued.mateId);
    const result = await startAsk(queued.ask as unknown as Ask, { fromQueue: true }).catch(() => "busy" as const);
    if (result === "started") await getDb().delete(textQueue).where(eq(textQueue.id, queued.id));
  }
}

/**
 * A notice from the app's outbox (delivery.ts), also as a text to the person's linked phone: the
 * mates texting first. Only to someone who has texted us (a link), on Pro or Max, not stopped; only
 * when the chat and line are healthy enough for unprompted texts; at most NUDGES_PER_DAY a day; and
 * backing off when they stop replying, ending with a last text that offers a way out (nudgeFor).
 * Quiet hours and the per-mate limits are the outbox's. True when the notice went as a text.
 */
export async function textNotice(userId: string, notice: { key: string; mateId: string | null; items: { title: string; body: string }[]; chatId: string | null; withLink: boolean }, now = new Date()) {
  if (!textingConfigured()) return false;
  const [link] = await getDb().select().from(textLinks)
    .where(and(eq(textLinks.clerkUserId, userId), isNull(textLinks.optedOutAt), isNotNull(textLinks.chatId)))
    .orderBy(desc(textLinks.linkedAt)).limit(1);
  if (!link?.chatId || !canText(await userPlan(userId))) return false;
  const day = now.toISOString().slice(0, 10);
  const today = link.nudgeDay === day ? link.nudgesToday : 0;
  const nudge = nudgeFor(link.nudgesUnanswered, link.lastNudgeAt, now.getTime());
  if (today >= NUDGES_PER_DAY || nudge === "hold") return false;
  if (!mayText(await chatHealth(link.chatId), await worstLine(), "proactive")) return false;

  const lead = await ensureDefaultMate(userId);
  const [mate] = notice.mateId && notice.mateId !== lead.id ? await getDb().select({ name: mates.name }).from(mates).where(eq(mates.id, notice.mateId)) : [];
  const chatId = notice.chatId ?? (notice.mateId ? mateChatId(notice.mateId) : null);
  const body = nudge === "last" ? LAST_NUDGE : nudgeText(notice.items, { prefix: mate ? `${mate.name}: ` : "", link: notice.withLink && chatId ? openChatLink(chatId) : null });
  if (!body) return false;
  const sent = await sendText(link.handle, body, { idempotencyKey: `notice:${notice.key}` });
  if (!sent.ok) {
    if (sent.reason === "opted_out") await getDb().update(textLinks).set({ optedOutAt: now }).where(eq(textLinks.handle, link.handle));
    return false;
  }
  await getDb().update(textLinks).set({ nudgesUnanswered: link.nudgesUnanswered + 1, lastNudgeAt: now, nudgeDay: day, nudgesToday: today + 1 }).where(eq(textLinks.handle, link.handle));
  return nudge === "send";
}

/** Whether a notice can reach this person by text at all (so it's kept even with no phone app). */
export async function canBeTexted(userId: string) {
  if (!textingConfigured()) return false;
  const [link] = await getDb().select({ handle: textLinks.handle }).from(textLinks)
    .where(and(eq(textLinks.clerkUserId, userId), isNull(textLinks.optedOutAt), isNotNull(textLinks.chatId))).limit(1);
  return !!link && canText(await userPlan(userId));
}
