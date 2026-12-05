import { useState } from "react";
import { MateAvatar } from "../chat/MateAvatar.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Select } from "../components/ui/Select.tsx";
import { Switch } from "../components/ui/Switch.tsx";
import { TextArea, TextField } from "../components/ui/TextField.tsx";
import type { Mate } from "../data/sampleCrew.ts";
import { cn } from "../lib/utils.ts";
import { useRoutineActions, useRoutineRuns, useRoutines } from "../remote/routines.ts";
import { deviceTimezone, onceText, type Routine } from "../remote/routines.logic.ts";
import { scheduleText, timeAgo } from "./places.logic.ts";

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WHEN = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

const RUN_TONE = { done: "bg-ok", working: "bg-brand", needsYou: "bg-caution", failed: "bg-danger" } as const;
const HOURS = Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: String(hour).padStart(2, "0") }));
const MINUTES = Array.from({ length: 60 }, (_, minute) => ({ value: String(minute).padStart(2, "0"), label: String(minute).padStart(2, "0") }));

/** When it runs, in words: its date for a one-off, else its days and time. */
const whenText = (routine: Routine) => (routine.once !== null ? onceText(routine.once, routine.timezone) : scheduleText(routine.days, routine.time));

/** What can be changed and saved; the rest (on, runs, who) the API keeps. */
const edits = (routine: Routine) => JSON.stringify([routine.name, routine.task, [...routine.days].sort(), routine.time]);

type DetailProps = {
  routine: Routine;
  isNew: boolean;
  mate: Mate | undefined;
  now: number;
  onSave: (routine: Routine) => Promise<string | null>;
  onToggle: (on: boolean) => void;
  onDelete: () => void;
};

/** One routine, editable: what it does, who does it, when, and how it went before. */
function RoutineDetail({ routine, isNew, mate, now, onSave, onToggle, onDelete }: DetailProps) {
  // Your changes stay here until you save them; on and off go to the API at once.
  const [draft, setDraft] = useState(routine);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { runs, loading } = useRoutineRuns(isNew ? null : routine.id);
  const dirty = isNew || edits(draft) !== edits(routine);
  const change = (next: Partial<Routine>) => setDraft({ ...draft, ...next });
  const on = isNew ? draft.on : routine.on;

  const [hour, minute] = draft.time.split(":");

  const save = async () => {
    setSaving(true);
    setError(await onSave({ ...draft, on }));
    setSaving(false);
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 px-6 py-6">
      {routine.drafted && !routine.on && (
        <p className="rounded-xl border border-brand/30 bg-brand/8 px-3.5 py-2.5 text-sm">Drafted for you · turn it on to start</p>
      )}
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold">{draft.name || "New routine"}</h2>
          <p className="text-xs text-ink-soft">{on ? (routine.nextAt ? `Next: ${WHEN.format(routine.nextAt)}` : whenText(draft)) : "Off"}</p>
        </div>
        <Switch label="Routine on" on={on} onChange={(next) => (isNew ? change({ on: next }) : onToggle(next))} />
      </div>

      <TextField label="Name" placeholder="Name, e.g. Morning briefing" maxLength={60} value={draft.name} onChange={(event) => change({ name: event.target.value })} />
      <TextArea label="What to do" rows={3} placeholder="What should your mate do each time?" value={draft.task} onChange={(event) => change({ task: event.target.value })} />

      {mate && (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">Who does it</legend>
          <div className="flex flex-wrap gap-1.5">
            <span className="flex h-9 items-center gap-2 rounded-full border border-brand bg-soft ps-1.5 pe-3 text-sm">
              <MateAvatar mate={{ ...mate, status: "idle" }} size={22} still />
              {mate.name}
            </span>
          </div>
          <p className="text-xs text-ink-soft">It runs in {mate.name}'s chat, where the results land.</p>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">When</legend>
        {draft.once !== null ? (
          <p className="text-sm">{whenText(draft)}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex gap-1">
                {DAY_LETTERS.map((letter, day) => (
                  <button
                    key={DAY_LABELS[day]}
                    type="button"
                    aria-pressed={draft.days.includes(day)}
                    aria-label={DAY_LABELS[day]}
                    onClick={() => change({ days: draft.days.includes(day) ? draft.days.filter((candidate) => candidate !== day) : [...draft.days, day] })}
                    className="size-8 rounded-full text-xs font-medium text-ink-soft transition-colors hover:bg-hover-fill aria-pressed:bg-brand aria-pressed:text-brand-ink"
                  >
                    {letter}
                  </button>
                ))}
              </div>
              <div role="group" aria-label="Time" className="flex items-center gap-1.5 tabular-nums">
                <Select label="Hour" value={String(Number(hour))} options={HOURS} onChange={(next) => change({ time: `${next}:${minute}` })} />
                <span aria-hidden="true" className="text-ink-soft">:</span>
                <Select label="Minute" value={minute!} options={MINUTES} onChange={(next) => change({ time: `${hour}:${next}` })} />
              </div>
            </div>
            <p className="text-xs text-ink-soft">{scheduleText(draft.days, draft.time)}</p>
          </>
        )}
      </fieldset>

      {dirty && (
        <div className="flex animate-fade flex-col gap-1.5">
          <Button size="sm" className="self-start" disabled={saving} onClick={() => void save()}>
            {isNew ? "Create routine" : "Save changes"}
          </Button>
          {error && <p className="text-xs text-danger-ink">{error}</p>}
        </div>
      )}

      {!isNew && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium">Past runs</h3>
          {loading ? (
            <div className="h-5 w-48 animate-pulse rounded bg-soft" />
          ) : runs.length === 0 ? (
            <p className="text-sm text-ink-soft">It hasn't run yet.</p>
          ) : (
            runs.map((run) => (
              <div key={run.id} className="flex items-center gap-2.5 text-sm">
                <span className={cn("size-1.5 shrink-0 rounded-full", RUN_TONE[run.status])} />
                <span className="min-w-0 flex-1 truncate">{run.summary}</span>
                <span className="shrink-0 text-2xs text-ink-soft">{timeAgo(run.at, now)}</span>
              </div>
            ))
          )}
        </section>
      )}

      <Button variant="ghost" size="sm" className="self-start text-danger-ink" onClick={onDelete}>
        {isNew ? "Discard" : "Delete routine"}
      </Button>
    </div>
  );
}

/**
 * Things your mates do on a schedule, as on the phone (apps/mobile/app/(app)/routine.tsx): the list
 * on the left with each one's schedule and switch, the one you pick on the right to change.
 */
export function RoutinesPage({ mates, leadId, mateOf }: { mates: Mate[]; leadId: string | null; mateOf: (chatId: string | null) => string | null }) {
  const { routines, loading, error } = useRoutines(mateOf);
  const actions = useRoutineActions();
  const [selected, setSelected] = useState<string | null>(null);
  // A routine made here, until it's saved; new ones run in your lead mate's chat.
  const [fresh, setFresh] = useState<Routine | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const now = Date.now();
  const routine = fresh ?? routines.find((candidate) => candidate.id === selected) ?? routines[0];
  const mateById = Object.fromEntries(mates.map((mate) => [mate.id, mate]));

  /** Runs a change from the list; the API's reason shows when it says no. */
  const attempt = async (work: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await work();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Couldn’t update this routine.");
    }
  };

  const create = () => {
    setFresh({ id: "new", name: "", task: "", mateId: leadId, days: [0, 1, 2, 3, 4, 5, 6], time: "8:00", on: true, once: null, nextAt: null, version: 1, timezone: deviceTimezone() });
  };

  const save = async (next: Routine) => {
    try {
      const id = await actions.save(next, next.id === "new");
      setFresh(null);
      setSelected(id);
      return null;
    } catch (cause) {
      return cause instanceof Error ? cause.message : "Couldn’t save. Your changes are still here.";
    }
  };

  return (
    <div className="flex h-full min-w-0 animate-fade flex-col">
        <header className="workspace-page-header flex h-13 shrink-0 items-center gap-3 border-b border-line px-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">Routines</h2>
            <p className="text-2xs text-ink-soft">{routines.filter((candidate) => candidate.on).length} on</p>
          </div>
          <Button size="xs" variant="outline" icon="plus" onClick={create}>
            New routine
          </Button>
        </header>
      <div className="flex min-h-0 flex-1">
      <aside className="flex w-80 shrink-0 flex-col border-r border-line">

        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {loading && [0, 1, 2].map((row) => <li key={row} className="mb-1 h-13 animate-pulse rounded-xl bg-soft" />)}
          {error && <li className="px-2.5 py-2 text-xs text-ink-soft">{error}</li>}
          {actionError && <li className="px-2.5 py-2 text-xs text-danger-ink">{actionError}</li>}
          {routines.map((candidate) => {
            const mate = candidate.mateId ? mateById[candidate.mateId] : undefined;
            return (
              <li key={candidate.id}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-current={!fresh && candidate.id === routine?.id ? "true" : undefined}
                  onClick={() => (setFresh(null), setSelected(candidate.id))}
                  onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && (event.preventDefault(), setFresh(null), setSelected(candidate.id))}
                  className="flex cursor-default items-center gap-3 rounded-xl px-2.5 py-2.5 outline-none transition-colors hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand aria-[current=true]:bg-soft"
                >
                  {mate && <MateAvatar mate={{ ...mate, status: "idle" }} size={28} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{candidate.name || "New routine"}</span>
                    <span className="block truncate text-xs text-ink-soft">{candidate.drafted && !candidate.on ? "Drafted for you" : whenText(candidate)}</span>
                  </span>
                  <span onClick={(event) => event.stopPropagation()}>
                    <Switch label={`${candidate.name} on`} on={candidate.on} onChange={(on) => void attempt(() => actions.setOn(candidate, on))} />
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </aside>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        {routine ? (
          <RoutineDetail
            key={routine.id}
            routine={routine}
            isNew={routine === fresh}
            mate={routine.mateId ? mateById[routine.mateId] : undefined}
            now={now}
            onSave={save}
            onToggle={(on) => void attempt(() => actions.setOn(routine, on))}
            onDelete={() => {
              if (routine === fresh) return setFresh(null);
              setSelected(null);
              void attempt(() => actions.remove(routine));
            }}
          />
        ) : (
          !loading && <p className="py-20 text-center text-sm text-ink-soft">No routines yet. Make one, or ask a mate in chat: "every morning, brief me on my day".</p>
        )}
      </div>
      </div>
    </div>
  );
}
