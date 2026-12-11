import assert from "node:assert/strict";
import { test } from "node:test";
import { createCdpRelayConnection, PAGE_SESSION_ID, type CdpRelayTarget } from "./CdpRelay.ts";

function relay(send: CdpRelayTarget["send"] = async () => ({})) {
  const written: Record<string, unknown>[] = [];
  let closed = false;
  const target: CdpRelayTarget = { send, targetId: async () => "T1", url: () => "http://localhost:5173/", title: () => "Bakery", userAgent: () => "Electron" };
  const connection = createCdpRelayConnection(target, (message) => written.push(JSON.parse(message) as Record<string, unknown>), () => (closed = true));
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { connection, written, settled, closed: () => closed };
}

test("Playwright connecting sees one page, announced when it asks to auto-attach", async () => {
  const { connection, written, settled } = relay();
  connection.receive(JSON.stringify({ id: 1, method: "Browser.getVersion" }));
  connection.receive(JSON.stringify({ id: 2, method: "Target.setAutoAttach", params: { autoAttach: true } }));
  await settled();
  assert.equal((written[0]!.result as { product: string }).product, "Electron");
  assert.deepEqual(written[1], { id: 2, result: {} });
  assert.equal(written[2]!.method, "Target.attachedToTarget");
  assert.deepEqual((written[2]!.params as { sessionId: string; targetInfo: { targetId: string } }).sessionId, PAGE_SESSION_ID);
  assert.equal((written[2]!.params as { targetInfo: { targetId: string } }).targetInfo.targetId, "T1");
});

test("page events wait until Playwright has the frame tree, then arrive in order", async () => {
  let answerTree: (value: unknown) => void = () => {};
  const { connection, written, settled } = relay((method) => (method === "Page.getFrameTree" ? new Promise((resolve) => (answerTree = resolve)) : Promise.resolve({})));
  connection.receive(JSON.stringify({ id: 1, method: "Target.setAutoAttach" }));
  await settled();
  connection.receive(JSON.stringify({ id: 2, method: "Page.getFrameTree", sessionId: PAGE_SESSION_ID }));
  connection.event("Page.frameNavigated", { frame: { id: "F" } }, undefined);
  await settled();
  assert.ok(!written.some((message) => message.method === "Page.frameNavigated"));
  answerTree({ frameTree: {} });
  await settled();
  const reply = written.findIndex((message) => message.id === 2);
  const event = written.findIndex((message) => message.method === "Page.frameNavigated");
  assert.ok(reply >= 0 && event > reply);
});

test("a command it can't answer fails alone, and only this page can be attached", async () => {
  const { connection, written, settled, closed } = relay();
  connection.receive(JSON.stringify({ id: 1, method: "Browser.close" }));
  connection.receive(JSON.stringify({ id: 2, method: "Target.attachToTarget", params: { targetId: "other" } }));
  await settled();
  assert.match((written[0]!.error as { message: string }).message, /Not supported/);
  assert.match((written[1]!.error as { message: string }).message, /Only this preview/);
  assert.equal(closed(), false);
});

test("the page's commands reach its debugger, a child frame's with its own session", async () => {
  const sent: [string, string | undefined][] = [];
  const { connection, settled } = relay(async (method, _params, sessionId) => {
    sent.push([method, sessionId]);
    return {};
  });
  connection.receive(JSON.stringify({ id: 1, method: "DOM.getDocument", sessionId: PAGE_SESSION_ID }));
  connection.receive(JSON.stringify({ id: 2, method: "DOM.getDocument", sessionId: "child-frame" }));
  connection.receive(JSON.stringify({ id: 3, method: "Runtime.runIfWaitingForDebugger", sessionId: PAGE_SESSION_ID }));
  await settled();
  assert.deepEqual(sent, [
    ["DOM.getDocument", undefined],
    ["DOM.getDocument", "child-frame"],
  ]);
});
