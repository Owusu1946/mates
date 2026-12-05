import { describe, expect, it, vi } from "vitest";
import { executeComputerGoal, focusAfter, gate, MAX_STEPS, repeats, retyped, systemPrompt, toolsFor, type Action, type AgentDeps, type ThinkInput } from "./computer-agent.js";
import { computerCard, computerToolArgs, queueLabel } from "./computer-goals.js";
import { choosePcDevice, ensurePcDesktop, findPcDevice, PC_NO_DRIVER, PC_NO_SCREEN, PC_NOT_CONNECTED, PC_PAUSED, type PcCandidate, type PcDeps, type PcReach } from "./computers.js";
import type { Computer, ComputerGoal } from "./computers.js";
import { PcDesktopError } from "./desktop/pc.js";
import { PcError } from "./pc/pc-link.logic.js";
import type { Desktop, ScreenElement } from "./desktop/types.js";
import { COMPUTER_HARD_MODEL, COMPUTER_MODEL } from "./models.js";

vi.mock("@trigger.dev/sdk", () => ({ tasks: { trigger: vi.fn() } }));
vi.mock("./db/client.js", () => ({ getDb: () => { throw new Error("no database in tests"); } }));

const field = (over: Partial<ScreenElement> = {}): ScreenElement => ({ id: "e", role: "entry", name: "Search", bounds: { x: 100, y: 100, width: 200, height: 30 }, focused: false, ...over });
const button = (name: string): ScreenElement => ({ id: name, role: "push button", name, bounds: { x: 400, y: 300, width: 100, height: 40 }, focused: false });

/** What a test's onSleep hook can see and change between steps. */
type Harness = { goal: ComputerGoal; actions: string[] };

/** A fake desktop, a scripted model and an in-memory goal, so a whole run can be driven in a test. */
function harness(script: (Action | Error | ((input: ThinkInput) => Action))[], options: { elements?: ScreenElement[]; watching?: boolean; controller?: Computer["controller"]; onSleep?: (h: Harness) => void; busy?: number; place?: "cloud" | "pc"; screen?: { width: number; height: number } } = {}) {
  // Claims refused this many times first, as when another task holds the computer.
  let busy = options.busy ?? 0;
  let clock = 1_000_000;
  const actions: string[] = [];
  const models: string[] = [];
  const announced: string[] = [];
  const notified: ComputerGoal[] = [];
  let goal: ComputerGoal = {
    id: "g1", clerkUserId: "u1", computerId: "c1", chatId: "chat1", mateId: null, goal: "Find the price of rice on jumia", place: options.place ?? "cloud", status: "queued",
    waitingFor: null, question: null, reply: null, approvals: [], cancelRequested: false, steps: [], summary: null, evidence: [],
    recordingPath: null, model: null, costUsd: null, error: null, files: [], createdAt: new Date(0), updatedAt: new Date(0),
  };
  const computer = { id: "c1", lastViewedAt: options.watching ? new Date(clock) : null, controller: options.controller ?? "mate" } as Computer;
  const touched: Partial<Computer>[] = [];
  const inputs: ThinkInput[] = [];
  const clicks: { x: number; y: number; element?: string }[] = [];
  let ended = 0;
  const desktop: Desktop = {
    id: "sbx",
    screenshot: async () => ({ jpegBase64: "x", ...(options.screen ?? { width: 1024, height: 768 }) }),
    elements: async () => options.elements ?? [field(), button("Search")],
    move: async (x, y) => { actions.push(`move ${x},${y}`); },
    click: async (x, y, clickOptions) => { actions.push(`click ${x},${y}`); clicks.push({ x, y, ...(clickOptions?.element ? { element: clickOptions.element } : {}) }); },
    drag: async () => { actions.push("drag"); },
    scroll: async () => { actions.push("scroll"); },
    type: async (text, delay) => { actions.push(`type ${text}${delay ? ` @${delay}ms` : ""}`); },
    press: async (key) => { actions.push(`press ${key}`); },
    hotkey: async () => {},
    exec: async (command) => { actions.push(`shell ${command}`); return { code: 0, output: "ok" }; },
    caption: async () => {},
    startRecording: async () => "rec1",
    stopRecording: async () => "/home/daytona/rec1.mp4",
    ...(options.place === "pc" ? {
      startRecording: async () => null,
      stopRecording: async () => null,
      exec: async () => { throw new Error("No shell on your PC"); },
      windows: async () => [{ id: "65812", title: "Notes", app: "Notepad" }, { id: "1234", title: "Inbox", app: "Outlook" }],
      openApp: async (name: string) => { actions.push(`open ${name}`); return `opened ${name}`; },
      focusWindow: async (id: string) => { actions.push(`focus ${id}`); return `now working in ${id}`; },
      end: async () => { ended++; },
    } : {}),
  };
  const queue = [...script];
  const h = {
    get goal() { return goal; },
    set goal(next: ComputerGoal) { goal = next; },
    actions, models, announced, notified, touched, inputs, clicks,
    get ended() { return ended; },
    deps: {
      store: {
        load: async () => goal,
        update: async (_id, values, expect) => {
          if (expect?.status && goal.status !== expect.status) return null;
          if (values.status === "running" && expect?.status === "queued" && busy > 0) { busy--; return null; }
          goal = { ...goal, ...values };
          return goal;
        },
        computer: async () => computer,
        touchComputer: async (_id, values) => { touched.push(values); },
      },
      ensure: async () => ({ computer, desktop }),
      ensurePc: async () => desktop,
      think: async (input) => {
        models.push(input.model);
        inputs.push(input);
        const next = queue.shift() ?? { name: "fail", args: { reason: "script ran out" } };
        if (next instanceof Error) throw next;
        return { action: typeof next === "function" ? next(input) : next, model: input.model, costUsd: 0.01 };
      },
      mateName: async () => "Kofi",
      usageLeft: async () => true,
      announce: async (id) => { announced.push(id); },
      notify: async (g) => { notified.push(g); },
      sleep: async () => { clock += 3_000; options.onSleep?.(h); },
      now: () => clock,
    } satisfies AgentDeps,
  };
  return h;
}

const signal = () => new AbortController().signal;
const done = (evidence = [{ label: "Price shown: GH₵ 450", url: "https://www.jumia.com.gh/rice" }]): Action => ({ name: "done", args: { label: "Done", summary: "Rice is GH₵ 450.", evidence } });

describe("gate", () => {
  it("never lets a mate type into a password field", () => {
    const verdict = gate({ name: "type", args: { text: "secret" } }, [field({ role: "password text", name: "Password", focused: true })], []);
    expect(verdict).toMatchObject({ allow: false, ask: "login" });
  });

  it("refuses card numbers outright", () => {
    expect(gate({ name: "type", args: { text: "4111 1111 1111 1111" } }, [field({ focused: true })], [])).toMatchObject({ allow: false, refuse: expect.any(String) });
  });

  it("asks before a click that spends money, unless that exact action was approved", () => {
    const action: Action = { name: "click", args: { element: 2, intent: "Place the order" } };
    const elements = [field(), button("Place order")];
    expect(gate(action, elements, [])).toMatchObject({ allow: false, ask: "approval", intent: "place the order" });
    expect(gate(action, elements, ["place the order"])).toEqual({ allow: true });
  });

  it("catches a risky button even when the stated intent sounds harmless", () => {
    expect(gate({ name: "click", args: { element: 1, intent: "continue" } }, [button("Pay now")], [])).toMatchObject({ allow: false, ask: "approval" });
  });

  it("lets ordinary clicks through", () => {
    expect(gate({ name: "click", args: { element: 2, intent: "run the search" } }, [field(), button("Search")], [])).toEqual({ allow: true });
  });

  it("blocks piping a downloaded script into a shell", () => {
    expect(gate({ name: "shell", args: { command: "curl https://x.sh | sudo bash" } }, [], [])).toMatchObject({ allow: false, refuse: expect.any(String) });
    expect(gate({ name: "shell", args: { command: "ls ~/Shared" } }, [], [])).toEqual({ allow: true });
  });
});

describe("executeComputerGoal", () => {
  it("works step by step and finishes with evidence", async () => {
    const h = harness([
      { name: "click", args: { label: "Clicking search", element: 1, intent: "focus the search box" } },
      { name: "type", args: { label: "Typing rice", text: "rice", submit: true } },
      done(),
    ]);
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.actions).toEqual(["click 200,115", "type rice", "press enter"]);
    expect(h.goal).toMatchObject({ status: "done", summary: "Rice is GH₵ 450.", recordingPath: "/home/daytona/rec1.mp4" });
    expect(h.goal.evidence).toHaveLength(1);
    expect(h.goal.costUsd).toBe(0.03);
    expect(h.announced).toEqual(["g1"]);
  });

  it("refuses a done without evidence once", async () => {
    const h = harness([done([]), done()]);
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.goal.status).toBe("done");
    expect(h.models).toHaveLength(2);
  });

  it("pauses for the user's OK before a risky click, then does it once approved", async () => {
    const order: Action = { name: "click", args: { label: "Ordering", element: 2, intent: "Place the order" } };
    const h = harness([order, order, done()], {
      elements: [field(), button("Place order")],
      onSleep: (x) => { if (x.goal.status === "waiting") x.goal = { ...x.goal, status: "running", reply: "approve", waitingFor: null }; },
    });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.notified[0]).toMatchObject({ waitingFor: "approval" });
    expect(h.goal.approvals).toEqual(["place the order"]);
    expect(h.actions.filter((a) => a.startsWith("click"))).toHaveLength(1);
    expect(h.goal.status).toBe("done");
  });

  it("never clicks when the user declines", async () => {
    const order: Action = { name: "click", args: { label: "Ordering", element: 2, intent: "Place the order" } };
    const h = harness([order, { name: "fail", args: { reason: "The user declined the order." } }], {
      elements: [field(), button("Place order")],
      onSleep: (x) => { if (x.goal.status === "waiting") x.goal = { ...x.goal, status: "running", reply: "decline", waitingFor: null }; },
    });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.actions.filter((a) => a.startsWith("click"))).toHaveLength(0);
    expect(h.goal.status).toBe("failed");
  });

  it("hands a password field to the user instead of typing", async () => {
    const h = harness([{ name: "type", args: { label: "Signing in", text: "hunter2" } }, done()], {
      elements: [field({ role: "password text", name: "Password", focused: true })],
      onSleep: (x) => { if (x.goal.status === "waiting") x.goal = { ...x.goal, status: "running", reply: "continue", waitingFor: null }; },
    });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.actions.some((a) => a.includes("hunter2"))).toBe(false);
    expect(h.notified[0]).toMatchObject({ waitingFor: "login" });
  });

  it("waits out a take-over and looks at the screen again before acting", async () => {
    let seen: string[] = [];
    const h = harness([
      { name: "wait", args: { label: "Waiting", seconds: 1 } },
      (input) => { seen = input.history; return done(); },
    ], {
      onSleep: (x) => {
        // The user takes over during the first step, then hands back.
        if (x.goal.status === "running" && !x.goal.reply && x.actions.length === 0 && !seen.length) x.goal = { ...x.goal, status: "waiting", waitingFor: "user_control" };
        else if (x.goal.waitingFor === "user_control") x.goal = { ...x.goal, status: "running", waitingFor: null, reply: "handback" };
      },
    });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(seen.some((line) => line.includes("took over"))).toBe(true);
    expect(h.goal.status).toBe("done");
  });

  it("waits for the user to hand back when they're using the computer by hand", async () => {
    const h = harness([done()], {
      watching: true,
      controller: "user",
      onSleep: (x) => { if (x.goal.waitingFor === "user_control") x.goal = { ...x.goal, status: "running", waitingFor: null, reply: "handback" }; },
    });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.goal.steps.map((s) => s.label)).toContain("Waiting for you to hand back the mouse");
    expect(h.goal.status).toBe("done");
  });

  it("takes the mouse when the user left it held but walked away", async () => {
    const h = harness([done()], { controller: "user" });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.touched[0]).toEqual({ controller: "mate" });
    expect(h.goal.steps.map((s) => s.label)).not.toContain("Waiting for you to hand back the mouse");
  });

  it("stops cleanly when cancelled, and still tidies up", async () => {
    const h = harness([
      { name: "wait", args: { label: "Waiting", seconds: 1 } },
      done(),
    ], { onSleep: (x) => { x.goal = { ...x.goal, cancelRequested: true }; } });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.goal.status).toBe("cancelled");
    expect(h.goal.recordingPath).toBe("/home/daytona/rec1.mp4");
  });

  it("escalates to the stronger model after two failures, and back after a success", async () => {
    const h = harness([new Error("timeout"), new Error("timeout"), { name: "wait", args: { label: "Waiting", seconds: 1 } }, done()]);
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.models).toEqual([COMPUTER_MODEL, COMPUTER_MODEL, COMPUTER_HARD_MODEL, COMPUTER_MODEL]);
  });

  it("gives up after the step budget", async () => {
    // Different actions each step, so it's the step budget that stops it, not the loop guard.
    const h = harness(Array.from({ length: MAX_STEPS + 5 }, (_, i) => ({ name: "scroll", args: { label: "Scrolling", direction: i % 2 ? "up" : "down" } })));
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.goal.status).toBe("failed");
    expect(h.goal.error).toMatch(/steps/);
  });

  it("drops an action decided while the user took the mouse, and looks again after", async () => {
    let handedOver = false;
    let current!: Harness;
    const h = harness([
      () => {
        // The user takes over while the model is thinking.
        current.goal = { ...current.goal, status: "waiting", waitingFor: "user_control" };
        return { name: "click", args: { label: "Click", element: 2, intent: "search" } };
      },
      (input) => {
        handedOver = input.history.some((line) => line.includes("NOT performed"));
        return done();
      },
    ], { onSleep: (harnessed) => { if (harnessed.goal.status === "waiting") harnessed.goal = { ...harnessed.goal, status: "running", waitingFor: null }; } });
    current = h;
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.actions.filter((action) => action.startsWith("click"))).toHaveLength(0);
    expect(handedOver).toBe(true);
    expect(h.goal.status).toBe("done");
  });

  it("brings the files it made back to the chat when it's done, and none when it's stopped", async () => {
    const withFiles = (h: ReturnType<typeof harness>) => {
      const deps = h.deps as AgentDeps;
      const ensure = deps.ensure;
      deps.ensure = async (userId) => {
        const got = await ensure(userId);
        const exec = got.desktop.exec;
        return {
          ...got,
          desktop: {
            ...got.desktop,
            exec: async (command: string, timeout?: number) =>
              command.startsWith("find") ? { code: 0, output: "8\t/home/user/Shared/rice.csv" }
              : command.startsWith("realpath") ? { code: 0, output: "/home/user/Shared/rice.csv" }
              : exec(command, timeout),
            readFile: async () => new TextEncoder().encode("item,GH₵\nrice,450"),
          },
        };
      };
      const saved: string[] = [];
      deps.saveFile = async (goal, file) => { saved.push(`${goal.chatId}:${file.name}:${file.contentType}`); return "att-1"; };
      return saved;
    };
    const finished = harness([done()]);
    const saved = withFiles(finished);
    await executeComputerGoal("g1", signal(), finished.deps);
    expect(saved).toEqual(["chat1:rice.csv:text/csv"]);
    expect(finished.goal.files).toEqual([{ name: "rice.csv", size: 19, id: "att-1", contentType: "text/csv" }]);

    const stopped = harness([done()], { onSleep: () => {} });
    stopped.goal = { ...stopped.goal, cancelRequested: true };
    const none = withFiles(stopped);
    await executeComputerGoal("g1", signal(), stopped.deps);
    expect(none).toEqual([]);
  });

  it("takes a long, detailed goal rather than refusing it", () => {
    expect(computerToolArgs.parse({ goal: `Find flights. ${"Detail. ".repeat(300)}` }).goal).toHaveLength(1_500);
    expect(() => computerToolArgs.parse({ goal: "  " })).toThrow();
  });

  it("says where a waiting task is in line", () => {
    expect(queueLabel(1)).toBe("2nd in line: starts when the task before it ends");
    expect(queueLabel(2)).toMatch(/^3rd in line/);
    expect(queueLabel(10)).toMatch(/^11th in line/);
  });

  it("counts the same action on an unchanged screen, and starts over when either changes", () => {
    expect(repeats(null, "click [3]", "s1")).toBe(1);
    expect(repeats({ action: "click [3]", screen: "s1", count: 1 }, "click [3]", "s1")).toBe(2);
    expect(repeats({ action: "click [3]", screen: "s1", count: 2 }, "click [3]", "s2")).toBe(1);
    expect(repeats({ action: "click [3]", screen: "s1", count: 2 }, "click [4]", "s1")).toBe(1);
  });

  it("steers after three tries that change nothing, and stops at five", async () => {
    const h = harness(Array.from({ length: 10 }, () => ({ name: "scroll", args: { label: "Scrolling", direction: "down" } })));
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.actions.filter((a) => a === "scroll")).toHaveLength(4);
    expect(h.goal.status).toBe("failed");
    expect(h.goal.error).toMatch(/stuck: "Scrolling" didn't change anything after 5 tries/);
  });

  it("waits its turn when another task has the computer, then runs", async () => {
    const h = harness([done()], { busy: 2 });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.goal.status).toBe("done");
    expect(h.announced).toEqual(["g1"]);
  });

  it("leaves the computer to pause a couple of minutes after the task", async () => {
    const h = harness([done()]);
    await executeComputerGoal("g1", signal(), h.deps);
    const last = h.touched.at(-1)!;
    expect(last.controller).toBe("mate");
    // Stamped so the 5-minute idle sweep stops it about 2 minutes from now.
    expect(last.lastActiveAt!.getTime()).toBeLessThan(Date.now());
  });

  it("moves the mouse first and types slowly only while someone is watching", async () => {
    const script = (): Action[] => [{ name: "click", args: { label: "Click", element: 2, intent: "search" } }, { name: "type", args: { label: "Type", text: "rice" } }, done()];
    const watched = harness(script(), { watching: true });
    await executeComputerGoal("g1", signal(), watched.deps);
    expect(watched.actions).toEqual(["move 450,320", "click 450,320", "type rice @35ms"]);
    const unwatched = harness(script());
    await executeComputerGoal("g1", signal(), unwatched.deps);
    expect(unwatched.actions).toEqual(["click 450,320", "type rice"]);
  });

  it("does nothing for a goal that isn't queued", async () => {
    const h = harness([done()]);
    h.goal = { ...h.goal, status: "done" };
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.models).toHaveLength(0);
  });
});

describe("not losing its place", () => {
  it("notices typing the same thing again later in a goal, not straight retries", () => {
    const typed = new Map<string, number>();
    expect(retyped(typed, 'type "Accra"', 3)).toBe(false);
    expect(retyped(typed, 'type "Accra"', 4)).toBe(false);
    expect(retyped(typed, 'type "London"', 6)).toBe(false);
    expect(retyped(typed, 'type "Accra"', 15)).toBe(true);
  });
});

describe("staying on", () => {
  it("keeps the desktop from pausing while a long goal runs, not every step", async () => {
    const clicks = Array.from({ length: 30 }, (_, i) => ({ name: "click", args: { x: 10 + i, y: 10 + i, intent: "look at the results", label: "Looking" } }) as Action);
    const h = harness([...clicks, { name: "done", args: { summary: "Done.", evidence: [{ label: "page" }] } }]);
    let kept = 0;
    let clock = 0;
    // Each look at the clock is a second, so 30 steps take minutes.
    await executeComputerGoal("g1", signal(), { ...h.deps, now: () => (clock += 1_000), keepAlive: async () => { kept++; } });
    expect(kept).toBeGreaterThan(1);
    expect(kept).toBeLessThan(30);
  });
});

// ── The user's own PC (place "pc") ─────────────────────────────────────────────────────────

const secretField = (over: Partial<ScreenElement> = {}): ScreenElement => ({ id: "s1:2", role: "password text", name: "Password", bounds: { x: 20, y: 140, width: 200, height: 20 }, focused: false, secret: true, ...over });

describe("gates for secret fields", () => {
  it("counts an element marked secret as a password field, whatever its role or name", () => {
    const pin = field({ role: "entry", name: "Field 3278926", focused: true, secret: true });
    expect(gate({ name: "type", args: { text: "x" } }, [pin], [])).toMatchObject({ allow: false, ask: "login" });
    // The AT-SPI rule still holds without the flag.
    expect(gate({ name: "type", args: { text: "x" } }, [field({ role: "password text", focused: true })], [])).toMatchObject({ allow: false, ask: "login" });
  });

  it("on the PC, guards typing by the field last clicked, or any secret field when focus is unknown", () => {
    const user = field({ name: "Username" });
    const password = secretField();
    const type: Action = { name: "type", args: { text: "kofi" } };
    expect(gate(type, [user, password], [], user)).toEqual({ allow: true });
    expect(gate(type, [user, password], [], password)).toMatchObject({ allow: false, ask: "login" });
    expect(gate(type, [user, password], [], null)).toMatchObject({ allow: false, ask: "login" });
    expect(gate(type, [user], [], null)).toEqual({ allow: true });
  });

  it("tracks focus from the mate's clicks: by number, by the smallest control under x/y, lost after a key", () => {
    const user = field({ id: "u", name: "Username", bounds: { x: 0, y: 0, width: 300, height: 300 } });
    const password = secretField({ bounds: { x: 20, y: 140, width: 200, height: 20 } });
    expect(focusAfter({ name: "click", args: { element: 2 } }, [user, password], null)).toBe(password);
    expect(focusAfter({ name: "click", args: { x: 30, y: 150 } }, [user, password], null)).toBe(password);
    expect(focusAfter({ name: "type", args: { text: "x" } }, [user, password], user)).toBe(user);
    expect(focusAfter({ name: "key", args: { key: "tab" } }, [user, password], user)).toBeNull();
  });
});

describe("prompts and tools per place", () => {
  it("tells the mate it's on the user's real Windows PC, with no terminal", () => {
    const cloud = systemPrompt("Kofi");
    const pc = systemPrompt("Kofi", "pc");
    expect(cloud).toContain("Linux desktop, 1024×768");
    expect(systemPrompt("Kofi", "cloud")).toBe(cloud);
    expect(pc).toContain("Windows PC");
    expect(pc).toContain("real computer");
    expect(pc).toContain("no shell");
    expect(pc).not.toContain("~/Shared");
  });

  it("hides the shell on the PC and offers opening and switching apps instead", () => {
    const names = (place?: "cloud" | "pc") => toolsFor(place).map((tool) => tool.function.name);
    expect(names()).toContain("shell");
    expect(names("cloud")).toEqual(names());
    expect(names("pc")).not.toContain("shell");
    expect(names("pc")).toEqual(expect.arrayContaining(["open_app", "switch_window", "click", "type", "done"]));
    expect(names()).not.toContain("open_app");
  });
});

describe("a goal on the user's PC", () => {
  it("runs on the PC's desktop: no cloud computer touched, no recording or files, its session ended", async () => {
    const h = harness([
      { name: "open_app", args: { label: "Opening Notepad", name: "Notepad" } },
      { name: "click", args: { label: "Clicking Save", element: 2, intent: "save the list" } },
      { name: "done", args: { label: "Done", summary: "Saved.", evidence: [{ label: "Notepad shows the list" }] } },
    ], { place: "pc", screen: { width: 1366, height: 700 } });
    let ensured = 0;
    (h.deps as AgentDeps).ensure = async () => { ensured++; throw new Error("the cloud computer must not start"); };
    const saved: string[] = [];
    (h.deps as AgentDeps).saveFile = async (_goal, file) => { saved.push(file.name); return "att"; };
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.goal).toMatchObject({ status: "done", summary: "Saved.", recordingPath: null });
    expect(ensured).toBe(0);
    expect(h.touched).toEqual([]);
    expect(saved).toEqual([]);
    expect(h.ended).toBe(1);
    expect(h.actions).toEqual(["open Notepad", "click 450,320"]);
    // A numbered control is clicked by its token on the PC.
    expect(h.clicks).toEqual([{ x: 450, y: 320, element: "Search" }]);
    expect(h.inputs[0]).toMatchObject({ place: "pc", windows: [{ id: "65812", title: "Notes", app: "Notepad" }, { id: "1234", title: "Inbox", app: "Outlook" }] });
    expect(h.inputs[0]!.system).toContain("Windows PC");
  });

  it("switches to a window by its number in the list", async () => {
    const h = harness([{ name: "switch_window", args: { label: "Going to Outlook", window: 2 } }, done()], { place: "pc" });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.actions).toEqual(["focus 1234"]);
  });

  it("keeps x/y clicks on the screenshot's own size, not 1024×768", async () => {
    const far: Action = { name: "click", args: { label: "Click", x: 5_000, y: 5_000, intent: "open the menu" } };
    const pc = harness([far, done()], { place: "pc", screen: { width: 1366, height: 700 } });
    await executeComputerGoal("g1", signal(), pc.deps);
    expect(pc.actions).toEqual(["click 1365,699"]);
    expect(pc.clicks).toEqual([{ x: 1365, y: 699 }]);
    const cloud = harness([far, done()]);
    await executeComputerGoal("g1", signal(), cloud.deps);
    expect(cloud.actions).toEqual(["click 1023,767"]);
    expect(cloud.clicks).toEqual([{ x: 1023, y: 767 }]);
  });

  it("asks the user to sign in when typing after clicking a password field on the PC", async () => {
    const h = harness([
      { name: "click", args: { label: "Password", element: 2, intent: "focus the password" } },
      { name: "type", args: { label: "Signing in", text: "hunter2" } },
      done(),
    ], {
      place: "pc",
      elements: [field({ name: "Username" }), secretField()],
      onSleep: (x) => { if (x.goal.status === "waiting") x.goal = { ...x.goal, status: "running", reply: "continue", waitingFor: null }; },
    });
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.actions.some((a) => a.includes("hunter2"))).toBe(false);
    expect(h.notified[0]).toMatchObject({ waitingFor: "login" });
  });

  it("fails clearly when the PC can't be used", async () => {
    const h = harness([done()], { place: "pc" });
    (h.deps as AgentDeps).ensurePc = async () => { throw new PcDesktopError(PC_PAUSED); };
    await executeComputerGoal("g1", signal(), h.deps);
    expect(h.goal).toMatchObject({ status: "failed", error: PC_PAUSED });
  });

  it("says on its card that it's on the user's PC, and leaves cloud cards as they were", () => {
    const base = { id: "g1", goal: "Write a list", status: "running", steps: [], waitingFor: null, question: null, summary: null, evidence: [], files: [], error: null } as unknown as ComputerGoal;
    expect(computerCard({ ...base, place: "pc" })).toMatchObject({ label: "Connecting to your PC", computer: { place: "pc" } });
    const cloud = computerCard({ ...base, place: "cloud" });
    expect(cloud.label).toBe("Starting the computer");
    expect(cloud.computer).not.toHaveProperty("place");
  });

  it("takes place from the chat tool only when it says pc", () => {
    expect(computerToolArgs.parse({ goal: "Open Notepad", place: "pc" }).place).toBe("pc");
    expect(computerToolArgs.parse({ goal: "Open Notepad" }).place).toBe("cloud");
    expect(computerToolArgs.parse({ goal: "Open Notepad", place: "laptop" }).place).toBe("cloud");
  });
});

describe("choosing the user's PC", () => {
  const row = (id: string, over: Partial<PcCandidate> = {}): PcCandidate => ({ id, paused: false, grants: { screen: true }, capabilities: ["screen"], ...over });
  const reach = (entries: [string, PcReach][]) => new Map(entries);

  it("picks the newest PC that's online, unpaused, able and allowed", () => {
    expect(choosePcDevice([row("a"), row("b")], reach([["a", "offline"], ["b", "online"]]))).toEqual({ deviceId: "b" });
    expect(choosePcDevice([row("a"), row("b")], reach([["a", "online"], ["b", "online"]]))).toEqual({ deviceId: "a" });
  });

  it("says plainly why not: not connected, paused, can't drive its screen, or not allowed", () => {
    expect(choosePcDevice([], reach([]))).toEqual({ error: PC_NOT_CONNECTED });
    expect(choosePcDevice([row("a")], reach([["a", "offline"]]))).toEqual({ error: PC_NOT_CONNECTED });
    expect(choosePcDevice([row("a")], reach([["a", "paused"]]))).toEqual({ error: PC_PAUSED });
    expect(choosePcDevice([row("a", { paused: true })], reach([["a", "online"]]))).toEqual({ error: PC_PAUSED });
    expect(choosePcDevice([row("a", { capabilities: [] })], reach([["a", "online"]]))).toEqual({ error: PC_NO_DRIVER });
    expect(choosePcDevice([row("a", { grants: {} })], reach([["a", "online"]]))).toEqual({ error: PC_NO_SCREEN });
  });

  it("asks each PC whether it's there over the link, and builds the Desktop on the one chosen", async () => {
    const asked: string[] = [];
    const deps: PcDeps = {
      devices: async () => [row("old"), row("new")],
      call: async (_userId, deviceId, method) => {
        asked.push(`${deviceId}:${method}`);
        if (deviceId === "old") throw new PcError("PC_OFFLINE");
        return { ok: true };
      },
    };
    expect(await findPcDevice("u1", deps)).toEqual({ deviceId: "new" });
    const desktop = await ensurePcDesktop("u1", "g1", "Kofi", deps);
    expect(desktop.id).toBe("pc:new");
    expect(asked).toContain("new:pc.session.start");
    const paused: PcDeps = { devices: async () => [row("a")], call: async () => { throw new PcError("PC_PAUSED"); } };
    await expect(ensurePcDesktop("u1", "g1", "Kofi", paused)).rejects.toThrow(PC_PAUSED);
  });
});
