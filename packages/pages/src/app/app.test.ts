import { describe, expect, it } from "vitest";
import {
  APP_CSP, APP_HELPER, APP_LIMITS, appDocumentHeaders, applyEdits, buildAppDocument, createAppBridge, parseShowHtml, parseUpdateHtml, RPC, visibleText, wholeDocument,
  type BridgeAdapter,
} from "./index.js";

describe("showing an app", () => {
  it("takes a title and html, and makes a fragment a whole page", () => {
    const shown = parseShowHtml({ title: "  Tip  calculator ", html: "<button>Go</button>", height: 9000 });
    expect(shown).toEqual({ ok: true, value: { title: "Tip calculator", html: wholeDocument("<button>Go</button>"), height: 720, uses: [], apps: [] } });
    expect(wholeDocument("<!DOCTYPE html><html></html>")).toBe("<!DOCTYPE html><html></html>");
  });

  it("refuses what it can't show, saying why", () => {
    expect(parseShowHtml({ title: "", html: "<p>x</p>" })).toMatchObject({ ok: false, error: expect.stringContaining("title") });
    expect(parseShowHtml({ title: "Big", html: "x".repeat(APP_LIMITS.htmlBytes + 1) })).toMatchObject({ ok: false, error: expect.stringContaining("over the") });
    expect(parseShowHtml({ title: "A", html: "<p>x</p>", uses: ["camera"] })).toMatchObject({ ok: false });
    expect(parseShowHtml({ title: "A", html: "<p>x</p>", uses: ["apps"] })).toMatchObject({ ok: false, error: expect.stringContaining("name the apps") });
  });

  it("naming apps turns on apps; tool slugs are checked", () => {
    const shown = parseShowHtml({ title: "Inbox", html: "<p>x</p>", apps: [{ app: "gmail", tools: ["GMAIL_FETCH_EMAILS", "bad tool"] }] });
    expect(shown.ok && [shown.value.uses, shown.value.apps]).toEqual([["apps"], [{ app: "gmail", tools: ["GMAIL_FETCH_EMAILS"] }]]);
  });
});

describe("changing an app", () => {
  it("takes edits or html, not both, and something to change", () => {
    expect(parseUpdateHtml({ pageId: "p1", edits: [{ find: "red", replace: "green" }] })).toEqual({ ok: true, value: { pageId: "p1", edits: [{ find: "red", replace: "green" }] } });
    expect(parseUpdateHtml({ pageId: "p1", html: "<p>a</p>", edits: [{ find: "a", replace: "b" }] })).toMatchObject({ ok: false });
    expect(parseUpdateHtml({ pageId: "p1" })).toMatchObject({ ok: false, error: expect.stringContaining("Nothing to change") });
  });

  it("applies edits in order, each found exactly once, or changes nothing", () => {
    expect(applyEdits("<b>red</b><i>blue</i>", [{ find: "red", replace: "green" }, { find: "<i>blue", replace: "<i>navy" }])).toEqual({ ok: true, value: "<b>green</b><i>navy</i>" });
    expect(applyEdits("a a", [{ find: "a", replace: "b" }])).toMatchObject({ ok: false, error: expect.stringContaining("more than once") });
    expect(applyEdits("abc", [{ find: "zzz", replace: "y" }])).toMatchObject({ ok: false, error: expect.stringContaining("edits[0]") });
  });

  it("reads only the words a person sees", () => {
    expect(visibleText("<style>a{}</style><h1>Call 024 123 4567</h1><script>const x='hidden'</script><p>Tom &amp; Ama</p>")).toBe("Call 024 123 4567 Tom & Ama");
  });
});

describe("the served document", () => {
  it("puts the theme and the bridge first in head, and takes out base, refresh and its own CSP", () => {
    const doc = buildAppDocument('<!doctype html><html><head><base href="https://evil.test/"><meta http-equiv="refresh" content="0;url=https://x.test"><meta http-equiv="Content-Security-Policy" content="default-src *"><title>T</title></head><body>Hi</body></html>', { accent: { light: "#123456", dark: "#abcdef" } });
    expect(doc.indexOf("<script>")).toBeLessThan(doc.indexOf("<title>"));
    expect(doc).toContain("--mates-accent:#123456");
    expect(doc).not.toMatch(/<base|http-equiv="refresh"|http-equiv="Content-Security-Policy"/i);
    expect(buildAppDocument("<p>bare</p>", { accent: { light: "#000", dark: "#fff" } })).toMatch(/^<!doctype html><html><head>.*<\/head><body><svg[^>]*>.*<\/svg><p>bare<\/p><\/body><\/html>$/s);
  });

  it("is sandboxed, calls out only to the CDNs, and never posts forms or frames anything", () => {
    expect(APP_CSP).toMatch(/^sandbox allow-scripts allow-forms; default-src 'none'/);
    expect(APP_CSP).toContain("connect-src https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com;");
    expect(APP_CSP).toContain("form-action 'none'");
    expect(APP_CSP).toContain("frame-src 'none'");
    expect(APP_CSP).not.toMatch(/img-src[^;]*https:(?!\/\/)/);
    const headers = appDocumentHeaders({ frameAncestors: ["https://pages.askorin.app"], cache: "immutable" });
    expect(headers["content-security-policy"]).toMatch(/frame-ancestors https:\/\/pages\.askorin\.app$/);
    expect(headers["cache-control"]).toContain("immutable");
  });

  it("keeps the client small", () => {
    expect(APP_HELPER.length).toBeLessThan(6_000);
  });
});

describe("the host bridge", () => {
  function host(overrides: Partial<Parameters<typeof createAppBridge>[0]> = {}) {
    const posted: Record<string, unknown>[] = [];
    const sent: string[] = [];
    const store = new Map<string, unknown>();
    const shared = new Map<string, unknown>();
    const picks: string[] = [];
    let now = 0;
    let engaged = false;
    const adapter: BridgeAdapter = {
      post: (message) => void posted.push(message),
      send: async (text) => void sent.push(text),
      open: () => {},
      setContext: () => {},
      state: { get: async (key) => store.get(key), set: async (key, value) => void store.set(key, value), keys: async () => [...store.keys()] },
      shared: { get: async (key) => shared.get(key), set: async (key, value) => void shared.set(key, value), keys: async () => [...shared.keys()], append: async (key, item) => void shared.set(key, [...((shared.get(key) as unknown[]) ?? []), item]) },
      ask: async (prompt) => `answer to ${prompt}`,
      data: async (name) => (name === "week" ? [{ title: "Standup" }] : undefined),
      pointed: (part) => void picks.push(part.text),
      callApp: async (_app, tool) => ({ ran: tool }),
      resize: () => {},
      engaged: () => engaged,
      now: () => now,
    };
    const bridge = createAppBridge({ adapter, theme: "dark", platform: "desktop", readOnly: false, uses: ["state", "shared", "ask", "data", "apps"], apps: [{ app: "gmail", tools: ["GMAIL_FETCH_EMAILS"] }], ...overrides });
    const rpc = async (id: string, method: string, params: Record<string, unknown> = {}) => {
      bridge.handle({ jsonrpc: "2.0", id, method, params });
      await new Promise((resolve) => setTimeout(resolve, 0));
      return [...posted].reverse().find((message) => message.id === id);
    };
    return { bridge, rpc, posted, sent, store, shared, picks, tick: (ms: number) => (now += ms), engage: () => (engaged = true) };
  }

  it("answers initialize with the theme and what the host does", async () => {
    const { rpc } = host();
    expect(await rpc("1", "ui/initialize", {})).toMatchObject({ result: { hostContext: { theme: "dark" }, hostCapabilities: { message: {}, updateModelContext: {} } } });
  });

  it("sends a message, then slows a page that sends too fast", async () => {
    const { rpc, sent, tick } = host();
    const say = { role: "user", content: [{ type: "text", text: "Book it" }] };
    expect(await rpc("1", "ui/message", say)).toMatchObject({ result: {} });
    expect(await rpc("2", "ui/message", say)).toMatchObject({ error: { code: RPC.refused } });
    tick(3_000);
    expect(await rpc("3", "ui/message", say)).toMatchObject({ result: {} });
    expect(sent).toEqual(["Book it", "Book it"]);
  });

  it("saves state only when asked for, within size", async () => {
    const { rpc, store } = host();
    await rpc("1", "mates/state/set", { key: "bill", value: 120 });
    expect(store.get("bill")).toBe(120);
    expect(await rpc("2", "mates/state/get", { key: "bill" })).toMatchObject({ result: { value: 120 } });
    expect(await rpc("3", "mates/state/set", { key: "big", value: "x".repeat(70_000) })).toMatchObject({ error: { code: RPC.invalidParams } });
    const plain = host({ uses: [] });
    expect(await plain.rpc("4", "mates/state/get", { key: "bill" })).toMatchObject({ error: { code: RPC.refused } });
  });

  it("calls an app only for a declared tool, after a real click", async () => {
    const { rpc, engage } = host();
    expect(await rpc("1", "mates/apps/call", { app: "gmail", tool: "GMAIL_FETCH_EMAILS" })).toMatchObject({ error: { message: expect.stringContaining("click") } });
    engage();
    expect(await rpc("2", "mates/apps/call", { app: "gmail", tool: "GMAIL_SEND_EMAIL" })).toMatchObject({ error: { code: RPC.refused } });
    expect(await rpc("3", "mates/apps/call", { app: "gmail", tool: "GMAIL_FETCH_EMAILS" })).toMatchObject({ result: { result: { ran: "GMAIL_FETCH_EMAILS" } } });
  });

  it("on a shared link, sending does nothing and apps are never called", async () => {
    const { rpc, sent, engage } = host({ readOnly: true });
    engage();
    expect(await rpc("1", "ui/message", { content: [{ type: "text", text: "hi" }] })).toMatchObject({ result: {} });
    expect(sent).toEqual([]);
    expect(await rpc("2", "mates/apps/call", { app: "gmail", tool: "GMAIL_FETCH_EMAILS" })).toMatchObject({ error: { code: RPC.refused } });
  });

  it("on a shared link, everyone adds to the same list, and the mate answers questions", async () => {
    const { rpc, shared, tick } = host({ readOnly: true });
    await rpc("1", "mates/shared/append", { key: "rsvp", item: { name: "Ama" } });
    await rpc("2", "mates/shared/append", { key: "rsvp", item: { name: "Kofi" } });
    expect(shared.get("rsvp")).toEqual([{ name: "Ama" }, { name: "Kofi" }]);
    expect(await rpc("3", "mates/ask", { prompt: "Is 9pm fine?" })).toMatchObject({ result: { text: "answer to Is 9pm fine?" } });
    expect(await rpc("4", "mates/ask", { prompt: "again" })).toMatchObject({ error: { code: RPC.refused } });
    tick(10_000);
    expect(await rpc("5", "mates/ask", { prompt: "again" })).toMatchObject({ result: {} });
    const quiet = host({ uses: [] });
    expect(await quiet.rpc("6", "mates/shared/get", { key: "rsvp" })).toMatchObject({ error: { code: RPC.refused } });
    expect(await quiet.rpc("7", "mates/ask", { prompt: "hi" })).toMatchObject({ error: { code: RPC.refused } });
  });

  it("reads a snapshot the mate saved, by a plain name, even on a shared link", async () => {
    const { rpc } = host({ readOnly: true });
    expect(await rpc("1", "mates/data/get", { name: "week" })).toMatchObject({ result: { value: [{ title: "Standup" }] } });
    expect(await rpc("2", "mates/data/get", { name: "../secrets" })).toMatchObject({ error: { code: RPC.invalidParams } });
    const plain = host({ uses: [] });
    expect(await plain.rpc("3", "mates/data/get", { name: "week" })).toMatchObject({ error: { code: RPC.refused } });
  });

  it("a part picked in Point mode is clipped and passed on; an empty pick is dropped", () => {
    const { bridge, picks } = host();
    bridge.handle({ jsonrpc: "2.0", method: "mates/pointed", params: { tag: "H2", text: "  Total:   GH¢120  ", selector: "main>h2" } });
    bridge.handle({ jsonrpc: "2.0", method: "mates/pointed", params: { tag: "DIV", text: "   " } });
    expect(picks).toEqual(["Total: GH¢120"]);
  });

  it("clamps the height, ignores what isn't JSON-RPC, and says what it doesn't do", async () => {
    const heights: number[] = [];
    const { bridge, rpc } = host();
    const resized = createAppBridge({ adapter: { ...({} as BridgeAdapter), resize: (h) => void heights.push(h), now: () => 0, post: () => {} }, theme: "light", platform: "web", readOnly: true, uses: [], apps: [] });
    resized.handle({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height: 5000 } });
    resized.handle({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height: 3 } });
    expect(heights).toEqual([720, 48]);
    bridge.handle("not json-rpc");
    expect(await rpc("9", "tools/call", {})).toMatchObject({ error: { code: RPC.notFound } });
  });
});
