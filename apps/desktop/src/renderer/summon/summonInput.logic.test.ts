import assert from "node:assert/strict";
import { test } from "node:test";
import { chatOfMate, defaultMate, latestExchange, matchMates, mentionQuery, screenFiles, wantsScreen, withoutMention } from "./summonInput.logic.ts";

test("a mention is the @word at the end of what you're typing", () => {
  assert.equal(mentionQuery("@"), "");
  assert.equal(mentionQuery("@es"), "es");
  assert.equal(mentionQuery("find hostels @Es"), "Es");
  assert.equal(mentionQuery("mail me@work"), null, "an email address isn't a mention");
  assert.equal(mentionQuery("@esi find hostels"), null, "only while you're still typing it");
  assert.equal(mentionQuery("no mention"), null);
});

test("choosing a mate takes the mention out of the text", () => {
  assert.equal(withoutMention("@es"), "");
  assert.equal(withoutMention("find hostels @es"), "find hostels ");
});

test("mates whose names start with it come first, then names or roles that contain it", () => {
  const mates = [
    { name: "Esi", role: "Research" },
    { name: "Yaw", role: "Builder" },
    { name: "Kwesi", role: "Money" },
  ];
  assert.deepEqual(matchMates(mates, "es").map((mate) => mate.name), ["Esi", "Kwesi"]);
  assert.deepEqual(matchMates(mates, "build").map((mate) => mate.name), ["Yaw"]);
  assert.deepEqual(matchMates(mates, "").map((mate) => mate.name), ["Esi", "Yaw", "Kwesi"]);
});

test("an ask goes to that mate's own chat", () => {
  const chats = [{ id: "g1", kind: "group", leadId: "ama" }, { id: "c1", kind: "mate", leadId: "ama" }, { id: "c2", kind: "mate", leadId: "kofi" }];
  assert.equal(chatOfMate(chats, "ama")?.id, "c1");
  assert.equal(chatOfMate(chats, "esi"), undefined);
});

test("the bar asks the mate you asked last, else your lead", () => {
  assert.equal(defaultMate(["ama", "kofi"], "kofi", "ama"), "kofi");
  assert.equal(defaultMate(["ama", "kofi"], "gone", "ama"), "ama");
  assert.equal(defaultMate(["kofi"], null, "ama"), "kofi");
  assert.equal(defaultMate([], null, null), null);
});

test("the bar shows your latest question from it and what the mate has said since", () => {
  const rows = [
    { author: "me", text: "Hi" },
    { author: "ama", text: "Hello" },
    { author: "me", text: "What's due today?" },
    { author: "ama", text: "Two things." },
    { author: "ama", text: "Also a page." },
  ];
  assert.deepEqual(latestExchange(rows, "What's due today?")?.replies.map((row) => row.text), ["Two things.", "Also a page."]);
  assert.equal(latestExchange(rows, null), null);
  assert.equal(latestExchange(rows, "never asked"), null);
  assert.deepEqual(latestExchange([...rows, { author: "me", text: "Thanks" }], "What's due today?")?.replies.length, 2);
});

test("questions about the screen switch the eye on; others don't", () => {
  for (const ask of ["what's wrong on my screen?", "Summarise this page", "what am I looking at", "fix this error", "What's this?", "explain the chart on the screen"]) assert.equal(wantsScreen(ask), true, ask);
  for (const ask of ["What's on my calendar?", "Write an email to Ama", "this is great", "screens for the office?"]) assert.equal(wantsScreen(ask), false, ask);
});

test("a look at the screen is its pictures then its details, dropping the whole screen when short of room", () => {
  const look = { shots: [{ name: "Front window.jpg", data: new Uint8Array([1]) }, { name: "Whole screen.jpg", data: new Uint8Array([2]) }], details: "{}" };
  assert.deepEqual(screenFiles(look, 4).map((file) => [file.name, file.type]), [["Front window.jpg", "image/jpeg"], ["Whole screen.jpg", "image/jpeg"], ["Screen details.json", "application/json"]]);
  assert.deepEqual(screenFiles(look, 2).map((file) => file.name), ["Front window.jpg", "Screen details.json"]);
  // A single picture is always kept.
  assert.deepEqual(screenFiles({ shots: [look.shots[1]!], details: "{}" }, 2).map((file) => file.name), ["Whole screen.jpg", "Screen details.json"]);
});
