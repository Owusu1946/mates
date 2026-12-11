import { activityStatus } from "../remote/activity.logic.ts";
import { useState } from "react";
import { MateAvatar } from "../chat/MateAvatar.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import type { Mate } from "../data/sampleCrew.ts";
import { cn } from "../lib/utils.ts";
import { ActivityPage } from "../places/ActivityPage.tsx";
import { RoutinesPage } from "../places/RoutinesPage.tsx";
import { useRoutines } from "../remote/routines.ts";
import { useHandling } from "./data.ts";

const OPEN_RUNS = new Set(["queued", "running", "waiting"]);
const STATUS: Record<string, string> = {
  stopping: "Stopping",
  queued: "Starting",
  running: "Working",
  waiting: "Needs you",
  completed: "Done",
  failed: "Didn’t finish",
  cancelled: "Stopped",
  active: "Watching",
  paused: "Paused",
  pending: "Scheduled",
  draft: "Needs confirmation",
};
const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const when = (value: string) => (Number.isNaN(Date.parse(value)) ? "Time unavailable" : WHEN.format(new Date(value)));

type WorkItem = {
  id: string;
  title: string;
  detail: string;
  status: string;
  mateId: string | null;
  chatId: string | null;
  timing: string;
  action?: { label: string; path: string; body?: unknown };
};

export function HandlingPage({
  mates,
  leadId,
  mateOf,
  onOpenChat,
  onAsk,
  initialTab = "open",
}: {
  mates: Record<string, Mate>;
  leadId: string | null;
  mateOf: (chatId: string | null) => string | null;
  onOpenChat: (id: string) => void;
  onAsk: () => void;
  initialTab?: "open" | "updates" | "routines";
}) {
  const work = useHandling();
  const routines = useRoutines(mateOf);
  const [tab, setTab] = useState(initialTab);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const items: WorkItem[] = [
    ...(work.runs.data ?? [])
      .filter((run) => (tab === "updates" ? !OPEN_RUNS.has(run.status) : OPEN_RUNS.has(run.status)))
      .map((run) => ({
        id: `run:${run.id}`,
        title: run.title.trim() || "Work with your mate",
        detail:
          run.error ||
          (run.cancelRequested && OPEN_RUNS.has(run.status)
            ? "Your mate has been asked to stop. This stays open until the work has stopped."
            : run.status === "waiting"
              ? "Your mate needs an answer or approval. Open the conversation to continue."
              : "The conversation holds the request, progress and result."),
        status: run.cancelRequested && OPEN_RUNS.has(run.status) ? "stopping" : run.status,
        mateId: mateOf(run.chatId),
        chatId: run.chatId,
        timing: `Updated ${when(run.updatedAt)}`,
        ...(!run.cancelRequested && (run.status === "queued" || run.status === "running")
          ? { action: { label: "Stop work", path: `/v1/runs/${encodeURIComponent(run.id)}/cancel` } }
          : {}),
      })),
    ...(tab === "updates"
      ? []
      : (work.reminders.data ?? []).map((reminder) => ({
          id: `reminder:${reminder.id}`,
          title: reminder.title,
          detail: reminder.body || "A reminder you asked your mate to set.",
          status: "pending",
          mateId: mateOf(reminder.chatId),
          chatId: reminder.chatId,
          timing: `Reminder ${when(reminder.remindAt)}`,
          action: { label: "Cancel reminder", path: `/v1/reminders/${encodeURIComponent(reminder.id)}/cancel` },
        }))),
    ...(tab === "updates"
      ? []
      : (work.watches.data ?? [])
          .filter((watch) => watch.status === "active" || watch.status === "paused")
          .map((watch) => ({
            id: `watch:${watch.id}`,
            title: watch.title,
            detail: watch.condition,
            status: watch.status,
            mateId: watch.mateId || mateOf(watch.chatId),
            chatId: watch.chatId,
            timing:
              watch.status === "paused"
                ? "Checks are paused"
                : watch.nextCheckAt
                  ? `Next check ${when(watch.nextCheckAt)}`
                  : "Waiting for a matching event",
            action: {
              label: watch.status === "paused" ? "Resume checks" : "Pause checks",
              path: `/v1/watches/${encodeURIComponent(watch.id)}/control`,
              body: { action: watch.status === "paused" ? "resume" : "pause", version: watch.version },
            },
          }))),
  ];
  const selected = items.find((item) => item.id === selectedId);
  const sections =
    tab === "updates"
      ? []
      : [
          { title: "Needs you", items: items.filter((item) => item.status === "waiting") },
          { title: "In progress", items: items.filter((item) => ["running", "queued", "stopping"].includes(item.status)) },
          { title: "Coming up", items: items.filter((item) => !["waiting", "running", "queued", "stopping"].includes(item.status)) },
        ];
  const failed = [work.runs.error, work.reminders.error, work.watches.error].filter(Boolean);
  const loading = work.runs.isPending || work.reminders.isPending || work.watches.isPending;
  const act = async (item: WorkItem) => {
    if (!item.action) return;
    setBusy(item.id);
    setError(null);
    try {
      await work.change(item.action.path, item.action.body);
    } catch (cause) {
      setError({ id: item.id, message: cause instanceof Error ? cause.message : "Couldn’t change that." });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex h-full min-w-0 flex-col animate-fade">
      <header className="workspace-page-header flex h-13 shrink-0 items-center gap-3 border-b border-line px-6">
        <h1 className="flex-1 text-sm font-semibold">Handling</h1>
        <Button size="sm" variant="ghost-muted" icon="message" onClick={onAsk}>
          Ask {leadId ? (mates[leadId]?.name ?? "your mate") : "your mate"}
        </Button>
      </header>
      <div className="flex shrink-0 items-center gap-1 border-b border-line px-6 py-2" aria-label="Handling views">
        {(
          [
            { id: "open", label: "Open" },
            { id: "updates", label: "Updates" },
            { id: "routines", label: "Routines" },
          ] as const
        ).map((option) => (
          <Button
            key={option.id}
            size="sm"
            variant={tab === option.id ? "secondary" : "ghost-muted"}
            aria-pressed={tab === option.id}
            onClick={() => {
              setTab(option.id);
              setSelectedId(null);
              setError(null);
            }}
          >
            {option.label}
          </Button>
        ))}
      </div>
      {tab === "routines" ? (
        <div className="min-h-0 flex-1">
          <RoutinesPage mates={Object.values(mates)} leadId={leadId} mateOf={mateOf} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 max-[900px]:flex-col">
          <div className={cn("min-h-0 min-w-0 flex-1 overflow-y-auto", selected && "max-[900px]:hidden")}>
            <div className="mx-auto flex max-w-3xl flex-col gap-7 px-6 py-7">
              {failed.map((failure, index) => (
                <p key={index} role="alert" className="text-sm text-danger-ink">
                  {failure?.message}{" "}
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      void work.runs.refetch();
                      void work.reminders.refetch();
                      void work.watches.refetch();
                    }}
                  >
                    Try again
                  </Button>
                </p>
              ))}
              {loading && (
                <div aria-label="Loading work" className="flex flex-col gap-3">
                  {[0, 1].map((id) => (
                    <div key={id} className="h-16 animate-pulse rounded-surface bg-soft" />
                  ))}
                </div>
              )}
              {tab === "open" && !loading && !failed.length && !items.length && (
                <div className="py-12">
                  <h2 className="text-lg font-semibold">Nothing left open</h2>
                  <p className="mt-2 max-w-md text-sm leading-6 text-ink-soft">
                    Work in progress, reminders and watches stay here. Talk to your mate whenever something needs handling.
                  </p>
                  <Button className="mt-5" variant="outline" size="sm" onClick={onAsk}>
                    Talk to your mate
                  </Button>
                </div>
              )}
              {sections
                .filter((section) => section.items.length > 0)
                .map((section) => (
                  <section key={section.title}>
                    <h2 className="mb-2 text-xs font-medium text-ink-soft">{section.title}</h2>
                    <ul className="flex flex-col gap-1">
                      {section.items.map((item) => {
                        const mate = item.mateId ? mates[item.mateId] : undefined;
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              aria-pressed={selected?.id === item.id}
                              onClick={() => {
                                setSelectedId(item.id);
                                setError(null);
                              }}
                              className="flex w-full items-start gap-3 rounded-surface px-5 py-4 text-left outline-none hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-brand aria-pressed:bg-soft"
                            >
                              {mate ? <MateAvatar mate={mate} size={30} /> : <Icon name="clock" size={24} className="text-ink-soft" />}
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium">{item.title}</span>
                                <span className="mt-1 block text-xs text-ink-soft">
                                  {mate?.name ?? "Your mate"} · {item.timing}
                                </span>
                              </span>
                              <span
                                className={cn(
                                  "shrink-0 pt-0.5 text-xs",
                                  item.status === "waiting"
                                    ? "text-caution-ink"
                                    : item.status === "failed"
                                      ? "text-danger-ink"
                                      : "text-ink-soft",
                                )}
                              >
                                {STATUS[item.status] ?? item.status}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              {tab === "open" && routines.routines.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTab("routines")}
                  className="flex items-center gap-3 rounded-surface px-5 py-4 text-left text-sm outline-none hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <Icon name="clock" />
                  <span className="flex-1">
                    {routines.routines.length} {routines.routines.length === 1 ? "routine" : "routines"}
                  </span>
                  <Icon name="chevronRight" size={14} />
                </button>
              )}
              {routines.error && tab === "open" && (
                <p role="alert" className="text-sm text-danger-ink">
                  {routines.error}
                </p>
              )}
            </div>
            {tab === "updates" && <ActivityPage embedded extraItems={(work.runs.data ?? []).filter((run) => !OPEN_RUNS.has(run.status)).map((run) => ({
              id: run.id, mateId: mateOf(run.chatId), chatId: run.chatId, title: run.title,
              status: activityStatus(run.status), at: Date.parse(run.updatedAt), result: run.error ?? undefined, unread: false,
            }))} mates={mates} mateOf={mateOf} onOpenChat={onOpenChat} />}
          </div>
          {selected && (
            <aside
              className="min-h-0 w-88 shrink-0 overflow-y-auto border-l border-line bg-raised px-6 py-6 max-[900px]:w-full max-[900px]:flex-1 max-[900px]:border-l-0"
              aria-label="Work details"
            >
              <div className="mb-6 flex items-center justify-between text-xs text-ink-soft">
                <span>Left with your mate</span>
                <Button variant="ghost-muted" size="icon-xs" icon="x" aria-label="Close work details" onClick={() => setSelectedId(null)} />
              </div>
              <h2 className="text-lg leading-7 font-semibold wrap-anywhere">{selected.title}</h2>
              <p className={cn("mt-3 text-sm", selected.status === "waiting" ? "text-caution-ink" : "text-ink-soft")}>
                {STATUS[selected.status] ?? selected.status}
              </p>
              <p className="mt-5 whitespace-pre-wrap wrap-anywhere text-sm leading-6 select-text">{selected.detail}</p>
              <dl className="my-7 flex flex-col gap-4 text-sm">
                <div>
                  <dt className="text-xs text-ink-soft">Responsible</dt>
                  <dd className="mt-1">{selected.mateId ? (mates[selected.mateId]?.name ?? "Your mate") : "Your mate"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-soft">Timing</dt>
                  <dd className="mt-1">{selected.timing}</dd>
                </div>
              </dl>
              <div className="flex flex-wrap gap-2">
                {selected.chatId && (
                  <Button size="sm" variant="outline" onClick={() => onOpenChat(selected.chatId!)}>
                    {selected.status === "waiting" ? "Answer in conversation" : "Open conversation"}
                  </Button>
                )}
                {selected.action && (
                  <Button size="sm" variant="ghost-muted" disabled={Boolean(busy)} onClick={() => void act(selected)}>
                    {busy === selected.id ? "Updating…" : selected.action.label}
                  </Button>
                )}
              </div>
              {error?.id === selected.id && (
                <p role="alert" className="mt-4 text-sm text-danger-ink">
                  {error.message}
                </p>
              )}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
