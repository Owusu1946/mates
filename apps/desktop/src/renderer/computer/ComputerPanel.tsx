import { useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon, type IconName } from "../components/ui/Icon.tsx";
import { Switch } from "../components/ui/Switch.tsx";
import type { Mate } from "../data/sampleCrew.ts";
import { tickTextContent } from "../lib/tickTextContent.ts";
import { cn } from "../lib/utils.ts";
import type { useComputer } from "../remote/computer.ts";
import { needsYou, statusLine, WAITING_TITLE, youHaveTheMouse, type ComputerGoalView, type ComputerPlace } from "./computer.logic.ts";
import { LiveView } from "./LiveView.tsx";

type Computer = ReturnType<typeof useComputer>;

const PLACES: { value: ComputerPlace; label: string; icon: IconName }[] = [
  { value: "cloud", label: "Cloud computer", icon: "globe" },
  { value: "thisPC", label: "This PC", icon: "monitor" },
];

/** What the phone shows while it starts (apps/mobile/app/(app)/computer.tsx). */
const BOOT_STEPS = [
  { at: 0, label: "Waking your computer" },
  { at: 3, label: "Powering on" },
  { at: 8, label: "Starting the desktop" },
  { at: 15, label: "Almost there" },
];

const TONES = { off: "bg-ink-soft", busy: "status-pulse bg-brand", ok: "bg-ok", needs: "status-pulse bg-caution", you: "bg-brand" } as const;

/** Starting up: the boot steps, counted from when it started, written in place each second. */
function Boot({ since, setup }: { since: string; setup: boolean }) {
  const started = Date.parse(since) || Date.now();
  return (
    <>
      <span className="size-5 animate-spin rounded-full border-2 border-ink-soft border-r-transparent" />
      <p className="text-sm text-ink-soft" ref={tickTextContent((now) => (setup ? "Setting up your computer for the first time" : [...BOOT_STEPS].reverse().find((step) => (now - started) / 1000 >= step.at)!.label), true)} />
    </>
  );
}

/** A task stopped for you: your OK, a sign-in you do yourself, or a question to answer. */
function Waiting({ goal, driver, computer, busy, run }: { goal: ComputerGoalView; driver: string; computer: Computer; busy: boolean; run: (work: () => Promise<unknown>) => void }) {
  const [reply, setReply] = useState("");
  const kind = goal.waitingFor;
  if (!kind || kind === "user_control") return null;
  const youHave = youHaveTheMouse(computer.view);
  return (
    <div className="animate-fade rounded-xl border border-caution/40 bg-caution-surface p-3">
      <div className="flex items-center gap-2 text-2xs font-medium text-caution-ink">
        <span className="size-1.5 rounded-full bg-caution" />
        {WAITING_TITLE[kind]}
      </div>
      {goal.question && <p className="mt-1.5 text-sm">{goal.question}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {kind === "approval" && (
          <>
            <Button size="sm" disabled={busy} onClick={() => run(() => computer.reply(goal.id, { choice: "approve" }))}>
              Allow
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => computer.reply(goal.id, { choice: "decline" }))}>
              Not now
            </Button>
          </>
        )}
        {kind === "login" &&
          (youHave ? (
            <Button size="sm" disabled={busy} onClick={() => run(() => computer.reply(goal.id, { choice: "continue" }))}>
              I've signed in, hand back to {driver}
            </Button>
          ) : (
            <Button size="sm" icon="hand" disabled={busy} onClick={() => run(() => computer.act("takeover"))}>
              Take over to sign in
            </Button>
          ))}
        {kind === "question" && (
          <form
            className="flex w-full gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const text = reply.trim();
              if (text) run(() => computer.reply(goal.id, { text }).then(() => setReply("")));
            }}
          >
            <input value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Your answer" className="h-8 min-w-0 flex-1 rounded-control border border-field-line bg-raised px-2.5 text-sm outline-none focus:border-brand" />
            <Button size="sm" type="submit" disabled={busy || !reply.trim()}>
              Send
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

/** Where your computer is: the app's cloud computer, or this PC (lending, from the desktop plan). */
function PlaceSettings() {
  const [place, setPlace] = useState<ComputerPlace>("cloud");
  // UI only: what you'd grant on this PC, until lending your computer is built.
  const [grants, setGrants] = useState({ screen: true, control: false, askNewApps: true });
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">Where your mates work</h3>
      <div role="radiogroup" aria-label="Where your mates work" className="grid grid-cols-2 gap-1 rounded-xl bg-soft p-1">
        {PLACES.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={place === option.value}
            onClick={() => setPlace(option.value)}
            className="flex h-10 items-center justify-center gap-2 rounded-lg text-sm text-ink-soft outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-brand aria-checked:bg-raised aria-checked:text-ink aria-checked:shadow-xs [&_svg]:size-4"
          >
            <Icon name={option.icon} />
            {option.label}
          </button>
        ))}
      </div>
      {place === "cloud" ? (
        <p className="rounded-xl border border-line p-3.5 text-sm text-ink-soft">
          A desktop of your own in the cloud, with Chrome, documents and files. Your mates use it for you, and you can too. It keeps your sign-ins and files, uses your plan's usage by the minute, and pauses a couple of minutes after a task.
        </p>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-line p-3.5">
          <p className="text-sm text-ink-soft">Coming soon: your mates use your apps and logins on this PC instead. You see everything they do, and moving your mouse or typing pauses them at once.</p>
          {[
            { key: "screen", label: "See the screen", detail: "To read what's on it" },
            { key: "control", label: "Use mouse and keyboard", detail: "To click and type for you" },
            { key: "askNewApps", label: "Ask before a new app", detail: "Chrome, Mail and Notes are allowed" },
          ].map((grant) => (
            <div key={grant.key} className="flex items-center gap-3 opacity-60">
              <div className="min-w-0 flex-1">
                <div className="text-sm">{grant.label}</div>
                <div className="text-2xs text-ink-soft">{grant.detail}</div>
              </div>
              <Switch label={grant.label} on={grants[grant.key as keyof typeof grants]} onChange={(on) => setGrants({ ...grants, [grant.key]: on })} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

type ComputerPanelProps = {
  computer: Computer;
  mates: Record<string, Mate>;
};

/**
 * Your computer beside the chat. One desktop your mates share (apps/api/src/computers.ts): who's
 * using it now, its screen live, Take over and Turn off, anything waiting on you, and where it is.
 * The same in every chat, because it's the same computer.
 */
export function ComputerPanel({ computer, mates }: ComputerPanelProps) {
  const [confirmOff, setConfirmOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const view = computer.view;
  const goal = view?.goal ?? null;
  const driver = goal?.mateId ? mates[goal.mateId] : undefined;
  const driverName = driver?.name ?? "Your mate";
  const youHave = youHaveTheMouse(view);
  const status = statusLine(view, driver?.name ?? null);

  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work()
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Your computer couldn’t do that. Try again."))
      .finally(() => setBusy(false));
  };

  if (!computer.loading && !computer.available)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <Icon name="monitor" size={28} className="text-ink-soft" />
        <p className="text-sm text-ink-soft">A computer of your own, for your mates to use, comes with Pro and Max.</p>
      </div>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section className="flex shrink-0 flex-col gap-2.5 p-4 pb-3">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">Your computer</h3>
          <span className="flex items-center gap-1.5 text-xs text-ink-soft">
            <span className={cn("size-1.5 rounded-full", TONES[status.tone])} />
            {status.text}
          </span>
        </div>

        <div className="aspect-[4/3] w-full">
          {view?.state === "on" && view.liveUrl ? (
            <LiveView url={view.liveUrl} control={youHave} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg border border-line bg-soft px-6 text-center">
              {view?.state === "starting" ? (
                <Boot since={view.since} setup={view.setup} />
              ) : view?.state === "stopping" ? (
                <>
                  <span className="size-5 animate-spin rounded-full border-2 border-ink-soft border-r-transparent" />
                  <p className="text-sm text-ink-soft">Turning off… Your files and sign-ins are kept for next time.</p>
                </>
              ) : view?.state === "on" ? (
                <p className="text-sm text-ink-soft">Connecting to the screen…</p>
              ) : (
                <>
                  <Icon name="monitor" size={28} className="text-ink-soft" />
                  <p className="text-sm text-ink-soft">{view?.error ?? "Your mates use it for you, and you can too."}</p>
                  <Button size="sm" icon="play" disabled={busy || computer.loading} onClick={() => run(() => computer.act("start"))}>
                    {view?.state === "error" ? "Start it again" : "Turn on your computer"}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        {view?.state === "on" && (
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant={youHave ? "default" : "outline"} icon="hand" disabled={busy} onClick={() => run(() => computer.act(youHave ? "handback" : "takeover"))}>
              {youHave ? (goal ? `Hand back to ${driverName}` : "Hand back") : "Take over"}
            </Button>
            {goal && !youHave && (
              <Button size="sm" variant="ghost" icon="square" disabled={busy} onClick={() => run(() => computer.cancel(goal.id))}>
                Stop this task
              </Button>
            )}
            <div className="flex-1" />
            {confirmOff ? (
              <span className="flex animate-fade items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => setConfirmOff(false)}>
                  Keep it on
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setConfirmOff(false);
                    run(() => computer.act("stop"));
                  }}
                >
                  Turn off
                </Button>
              </span>
            ) : (
              <Button size="sm" variant="ghost-muted" icon="x" onClick={() => setConfirmOff(true)}>
                Turn off
              </Button>
            )}
          </div>
        )}
        {error && <p className="text-xs text-danger-ink">{error}</p>}
      </section>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 pt-1">
        {youHave && (
          <p className="text-xs text-ink-soft">
            You have the mouse. Click and type on the screen; {goal ? `${driverName} waits until you hand back, and never sees what you type.` : "hand back when you're done."}
          </p>
        )}
        {goal && needsYou(goal) && <Waiting goal={goal} driver={driverName} computer={computer} busy={busy} run={run} />}

        {goal && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">
              {driverName}: {goal.goal}
            </h3>
            <p className="flex min-h-7 items-center gap-2.5 text-sm">
              <span className={cn("size-1.5 shrink-0 rounded-full", goal.status === "running" ? "status-pulse bg-brand" : "bg-ink-soft/50")} />
              {goal.status === "queued" ? "Waiting for the computer" : goal.step ?? "Getting started"}
            </p>
          </section>
        )}

        <PlaceSettings />
      </div>
    </div>
  );
}
