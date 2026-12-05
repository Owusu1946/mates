import { describe, expect, it } from "vitest";
import { PcError } from "../pc/pc-link.logic.js";
import { connectPcDesktop, PcDesktopError, type PcCall } from "./pc.js";

const state = (over: Record<string, unknown> = {}) => ({
  jpegBase64: "jpeg",
  width: 1366,
  height: 700,
  scale: 0.5,
  origin: { x: 10, y: 20 },
  window: { id: "65812", title: "Notes", app: "Notepad" },
  elements: [
    { id: "s00000001:0", role: "push button", name: "Save", bounds: { x: 1, y: 2, width: 30, height: 20 }, focused: false, secret: false },
    { id: "s00000001:1", role: "password text", name: "Password", bounds: { x: 5, y: 40, width: 100, height: 20 }, focused: false, secret: true },
  ],
  windows: [{ id: "65812", title: "Notes", app: "Notepad", minimized: false }, { id: "1234", title: "Inbox", app: "Outlook", minimized: true }],
  ...over,
});

/** A fake PC link: records every call (never the screen), answers `state` from a script. */
function fakePc(answers: Partial<Record<string, (params: Record<string, unknown>) => unknown>> = {}) {
  const calls: { method: string; params: Record<string, unknown>; timeoutMs?: number }[] = [];
  const call: PcCall = async (method, params, timeoutMs) => {
    calls.push({ method, params, timeoutMs });
    const answer = answers[method];
    if (answer) return answer(params);
    if (method === "state") return state();
    return { ok: true };
  };
  return { calls, call };
}

const connect = (call: PcCall) => connectPcDesktop({ deviceId: "d1", goalId: "g1", mateName: "Kofi", call });

describe("the PC as a Desktop", () => {
  it("starts the mate's session on the PC, named for the mate", async () => {
    const pc = fakePc();
    const desktop = await connect(pc.call);
    expect(desktop.id).toBe("pc:d1");
    expect(pc.calls[0]).toMatchObject({ method: "pc.session.start", params: { goalId: "g1", mateName: "Kofi" } });
  });

  it("shares one state call between the screenshot and the elements, and marks secret fields", async () => {
    const pc = fakePc();
    const desktop = await connect(pc.call);
    const [shot, elements] = await Promise.all([desktop.screenshot(), desktop.elements(150)]);
    expect(pc.calls.filter((c) => c.method === "state")).toHaveLength(1);
    expect(shot).toEqual({ jpegBase64: "jpeg", width: 1366, height: 700 });
    expect(elements).toEqual([
      { id: "s00000001:0", role: "push button", name: "Save", bounds: { x: 1, y: 2, width: 30, height: 20 }, focused: false, secret: false },
      { id: "s00000001:1", role: "password text", name: "Password", bounds: { x: 5, y: 40, width: 100, height: 20 }, focused: false, secret: true },
    ]);
    expect(await desktop.elements(1)).toHaveLength(1);
    expect(await desktop.windows!()).toEqual([{ id: "65812", title: "Notes", app: "Notepad" }, { id: "1234", title: "Inbox", app: "Outlook" }]);
    // The next step's screenshot looks again.
    await desktop.screenshot();
    expect(pc.calls.filter((c) => c.method === "state")).toHaveLength(2);
  });

  it("maps every action to its device method, in screenshot coordinates, a numbered control by its token", async () => {
    const pc = fakePc();
    const desktop = await connect(pc.call);
    await desktop.click(15, 12, { element: "s00000001:0" });
    await desktop.click(700, 300, { button: "right", double: true });
    await desktop.type("hello");
    await desktop.press("enter", ["ctrl"]);
    await desktop.hotkey("ctrl+s");
    await desktop.scroll(10, 20, "down", 4);
    await desktop.drag(1, 2, 3, 4);
    await desktop.move(5, 6);
    expect(pc.calls.slice(1).map(({ method, params }) => ({ method, params }))).toEqual([
      { method: "click", params: { goalId: "g1", element: "s00000001:0", button: "left", double: false } },
      { method: "click", params: { goalId: "g1", x: 700, y: 300, button: "right", double: true } },
      { method: "type", params: { goalId: "g1", text: "hello" } },
      { method: "press", params: { goalId: "g1", key: "enter", modifiers: ["ctrl"] } },
      { method: "hotkey", params: { goalId: "g1", keys: "ctrl+s" } },
      { method: "scroll", params: { goalId: "g1", x: 10, y: 20, direction: "down", amount: 4 } },
      { method: "drag", params: { goalId: "g1", fx: 1, fy: 2, tx: 3, ty: 4 } },
      { method: "move", params: { goalId: "g1", x: 5, y: 6 } },
    ]);
  });

  it("has no shell, no files and no recordings; caption is quiet for now", async () => {
    const pc = fakePc();
    const desktop = await connect(pc.call);
    await expect(desktop.exec("dir")).rejects.toThrow("No shell on your PC");
    expect(desktop.readFile).toBeUndefined();
    expect(await desktop.startRecording("goal")).toBeNull();
    expect(await desktop.stopRecording("rec")).toBeNull();
    await desktop.caption("Kofi · Opening Notepad");
    expect(pc.calls.map((c) => c.method)).toEqual(["pc.session.start"]);
  });

  it("opens and switches apps, and ends the session", async () => {
    const pc = fakePc({
      "app.open": () => ({ ok: true, window: { id: "77", title: "Untitled - Notepad", app: "Notepad" } }),
      "window.focus": () => ({ ok: true, window: { id: "1234", title: "Inbox", app: "Outlook" } }),
    });
    const desktop = await connect(pc.call);
    expect(await desktop.openApp!("Notepad")).toBe('opened Notepad: "Untitled - Notepad"');
    expect(await desktop.focusWindow!("1234")).toBe('now working in "Inbox" (Outlook)');
    await desktop.end!();
    expect(pc.calls.slice(1).map((c) => [c.method, c.params])).toEqual([["app.open", { goalId: "g1", name: "Notepad" }], ["window.focus", { goalId: "g1", id: "1234" }], ["pc.session.end", { goalId: "g1" }]]);
  });

  it("turns the link's refusals into sentences that end the goal; other failures stay as they are", async () => {
    const offline = fakePc({ state: () => { throw new PcError("PC_OFFLINE", "gone"); } });
    const desktop = await connect(offline.call);
    await expect(desktop.screenshot()).rejects.toBeInstanceOf(PcDesktopError);
    await expect(desktop.screenshot()).rejects.toThrow("Your PC went offline");
    const denied = fakePc({ click: () => { throw new PcError("SCREEN_NOT_ALLOWED"); } });
    await expect((await connect(denied.call)).click(1, 1)).rejects.toThrow("hasn't allowed screen use");
    const odd = fakePc({ click: () => { throw new PcError("DRIVER_STALE_REVISION"); } });
    await expect((await connect(odd.call)).click(1, 1)).rejects.not.toBeInstanceOf(PcDesktopError);
  });
});
