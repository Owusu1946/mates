import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_NOTIFICATION_PREFS, RecentOpens, alreadySeen, escapeXml, externalOf, noticeAllowed, parseNotificationPrefs, targetChat, toastXml } from "./DesktopNotifications.logic.ts";

test("the page's notification settings are checked; anything else is refused", () => {
  assert.deepEqual(parseNotificationPrefs({ show: false, done: true, needsYou: false, friends: true, sound: false, badge: false, quietHours: true }), { show: false, done: true, needsYou: false, friends: true, sound: false, badge: false });
  // Saved before the master switch and the badge switch: both on.
  assert.deepEqual(parseNotificationPrefs({ done: true, needsYou: false, friends: true, sound: false }), { show: true, done: true, needsYou: false, friends: true, sound: false, badge: true });
  assert.equal(parseNotificationPrefs({ show: "no", done: true, needsYou: true, friends: true, sound: true })?.show, true);
  assert.equal(parseNotificationPrefs({ done: "yes", needsYou: true, friends: true, sound: true }), null);
  assert.equal(parseNotificationPrefs(null), null);
});

test("friends' notices follow Friends; the rest show while done or needs-you is on", () => {
  const off = { ...DEFAULT_NOTIFICATION_PREFS, friends: false };
  assert.equal(noticeAllowed({ url: "/friends" }, off), false);
  assert.equal(noticeAllowed({ chatId: "mate_esi", mateRequestId: "r" }, off), false);
  assert.equal(noticeAllowed({ chatId: "mate_esi" }, off), true);
  assert.equal(noticeAllowed({ chatId: "mate_esi" }, { ...off, done: false, needsYou: false }), false);
  assert.equal(noticeAllowed({ chatId: "mate_esi" }, { ...off, done: false }), true);
});

test("with notifications off on this computer, nothing shows", () => {
  const hidden = { ...DEFAULT_NOTIFICATION_PREFS, show: false };
  assert.equal(noticeAllowed({ chatId: "mate_esi" }, hidden), false);
  assert.equal(noticeAllowed({ url: "/friends" }, hidden), false);
});

test("a notice about the chat you're looking at, in the focused window, isn't shown", () => {
  const chat = { kind: "chat", chatId: "mate_esi" } as const;
  assert.equal(alreadySeen(chat, { focused: true, chatId: "mate_esi" }), true);
  assert.equal(alreadySeen(chat, { focused: false, chatId: "mate_esi" }), false);
  assert.equal(alreadySeen(chat, { focused: true, chatId: "mate_kofi" }), false);
  assert.equal(alreadySeen({ kind: "appPath", path: "/friends" }, { focused: true, chatId: null }), false);
  assert.equal(targetChat({ kind: "morningBrief", id: "x", chatId: "mate_esi" }), "mate_esi");
  assert.equal(targetChat({ kind: "reminder", url: "https://example.com", chatId: "mate_esi" }), null);
});

test("a link with no chat to open goes to the browser; everything else opens Mates", () => {
  assert.equal(externalOf({ kind: "external", url: "https://example.com/" }), "https://example.com/");
  assert.equal(externalOf({ kind: "reminder", url: "https://example.com/" }), "https://example.com/");
  assert.equal(externalOf({ kind: "codeRun", url: "https://github.com/" }), "https://github.com/");
  assert.equal(externalOf({ kind: "codeRun", chatId: "mate_kofi" }), null);
  assert.equal(externalOf({ kind: "reminder", chatId: "mate_esi" }), null);
  assert.equal(externalOf({ kind: "appPath", path: "/friends" }), null);
});

test("toast text and attributes are escaped", () => {
  assert.equal(escapeXml(`<a href="x">Tom & 'Jerry'</a>\u0007`), "&lt;a href=&quot;x&quot;&gt;Tom &amp; &apos;Jerry&apos;&lt;/a&gt;");
  const xml = toastXml({ title: "Esi <3", body: "Fish & chips", launch: "mates://open?chat=mate_esi&message=x", silent: true, icon: "C:\\Program Files\\Mates\\icon #1.png" });
  assert.match(xml, /^<toast activationType="protocol" launch="mates:\/\/open\?chat=mate_esi&amp;message=x">/);
  assert.match(xml, /<text>Esi &lt;3<\/text><text>Fish &amp; chips<\/text>/);
  assert.match(xml, /src="file:\/\/\/C:\/Program%20Files\/Mates\/icon%20%231.png"/);
  assert.match(xml, /<audio silent="true"\/><\/toast>$/);
  // Sound on, no body, no icon: just the title.
  const plain = toastXml({ title: "Done", body: "", launch: "mates://open", silent: false });
  assert.equal(plain, `<toast activationType="protocol" launch="mates://open"><visual><binding template="ToastGeneric"><text>Done</text></binding></visual></toast>`);
});

test("the same target opened twice within a few seconds counts once", () => {
  const opens = new RecentOpens(5_000);
  const target = { kind: "chat", chatId: "mate_esi" } as const;
  assert.equal(opens.fresh(target, 0), true);
  assert.equal(opens.fresh({ ...target }, 1_000), false);
  assert.equal(opens.fresh({ kind: "chat", chatId: "mate_kofi" }, 1_000), true);
  assert.equal(opens.fresh(target, 6_000), true);
});
