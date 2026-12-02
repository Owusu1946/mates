import { use, useState } from "react";
import { useAuth } from "../../auth/account.ts";
import { apiFetch } from "../../lib/api.ts";
import { Button } from "../../components/ui/Button.tsx";
import { Icon } from "../../components/ui/Icon.tsx";
import type { Card, ComputerFile } from "../../data/sampleCrew.ts";
import { WAITING_TITLE } from "../../computer/computer.logic.ts";
import { useComputer } from "../../remote/computer.ts";
import { OpenComputerContext } from "../openComputer.ts";
import { CardGlyph, CardSurface } from "./CardParts.tsx";

type ComputerCardData = Extract<Card, { type: "computer" }>;

const SKIPPED = { too_big: "too big to bring back; open the computer", limit: "left on the computer", type: "not a file type that comes back" } as const;

/**
 * What the task made, brought back as your attachments: each downloads with its own name. Files
 * that stayed on the computer are named, with why.
 */
function TaskFiles({ files }: { files: ComputerFile[] }) {
  const { getToken } = useAuth();
  const [failed, setFailed] = useState<string | null>(null);
  const download = async (file: ComputerFile) => {
    setFailed(null);
    try {
      const response = await apiFetch(() => getToken(), `/v1/attachments/${encodeURIComponent(file.id!)}`);
      if (!response.ok) throw new Error();
      const url = URL.createObjectURL(await response.blob());
      const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setFailed(file.name);
    }
  };
  return (
    <div className="mt-2.5 flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-1.5">
        {files.filter((file) => file.id).map((file) => (
          <button
            key={file.id}
            type="button"
            onClick={() => void download(file)}
            title={`Download ${file.name}`}
            className="flex h-8 max-w-60 items-center gap-1.5 rounded-lg border border-line bg-raised px-2.5 text-xs outline-none transition-colors hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Icon name="download" size={14} className="shrink-0 text-ink-soft" />
            <span className="truncate">{file.name}</span>
          </button>
        ))}
      </div>
      {files.filter((file) => file.skipped).map((file) => (
        <p key={file.name} className="text-2xs text-ink-soft">
          {file.name}: {SKIPPED[file.skipped!]}
        </p>
      ))}
      {failed && <p className="text-2xs text-danger-ink">Couldn’t download {failed}. Try again.</p>}
    </div>
  );
}

/**
 * A task on your computer, in the chat that asked for it: what it's doing now, and anything it
 * needs from you (your OK, a sign-in on the live view, an answer), the phone's way
 * (apps/mobile/src/chat/computer-card.tsx). While the task is live it follows the computer itself
 * (the same query as the panel); after, it shows how it ended. Watch opens the computer beside the chat.
 */
export function ComputerCard({ card }: { card: ComputerCardData }) {
  const computer = useComputer();
  const openComputer = use(OpenComputerContext);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The computer's current task is this one: its live state wins over the card's snapshot.
  const live = computer.view?.goal?.id === card.goalId ? computer.view.goal : null;
  const status = live?.status ?? card.status;
  const waitingFor = live ? live.waitingFor : card.waitingFor;
  const question = live?.question ?? card.question;
  const step = live?.step ?? card.step;
  const active = status === "queued" || status === "running" || status === "waiting";
  const youHave = computer.view?.state === "on" && computer.view.controller === "user";

  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work()
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Your computer couldn’t do that. Try again."))
      .finally(() => setBusy(false));
  };

  const line =
    status === "done" ? card.summary ?? "Done on your computer."
    : status === "failed" ? card.error ?? "Couldn’t finish on the computer."
    : status === "cancelled" ? "Stopped."
    : status === "queued" ? "Waiting for the computer"
    : status === "waiting" && waitingFor && waitingFor !== "user_control" ? WAITING_TITLE[waitingFor]
    : waitingFor === "user_control" ? "You have the mouse"
    : step ?? "Starting the computer";

  return (
    <CardSurface>
      <div className="flex items-start gap-3 px-4 py-3">
        <CardGlyph>
          <Icon name="monitor" />
        </CardGlyph>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-medium">
            <span className="min-w-0 truncate">{card.goal}</span>
            {status === "running" && <span className="size-3 shrink-0 animate-spin rounded-full border-[1.5px] border-ink-soft border-r-transparent" aria-label="Working" />}
            {status === "done" && <Icon name="check" size={14} className="shrink-0 text-ok-ink" />}
            {status === "failed" && <Icon name="alert" size={14} className="shrink-0 text-danger-ink" />}
            {status === "waiting" && waitingFor !== "user_control" && <span className="size-1.5 shrink-0 rounded-full bg-caution" aria-label="Needs you" />}
          </p>
          <p className="mt-0.5 line-clamp-2 select-text text-xs text-ink-soft">{line}</p>
          {active && status === "waiting" && question && waitingFor !== "user_control" && <p className="mt-2 select-text text-sm">{question}</p>}

          {active && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {status === "waiting" && waitingFor === "approval" && (
                <>
                  <Button size="sm" disabled={busy} onClick={() => run(() => computer.reply(card.goalId, { choice: "approve" }))}>
                    Allow
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => computer.reply(card.goalId, { choice: "decline" }))}>
                    Not now
                  </Button>
                </>
              )}
              {status === "waiting" && waitingFor === "login" &&
                (youHave ? (
                  <Button size="sm" disabled={busy} onClick={() => run(() => computer.reply(card.goalId, { choice: "continue" }))}>
                    I've signed in
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    icon="hand"
                    disabled={busy}
                    onClick={() => {
                      openComputer?.();
                      run(() => computer.act("takeover"));
                    }}
                  >
                    Take over to sign in
                  </Button>
                ))}
              {status === "waiting" && waitingFor === "question" && (
                <form
                  className="flex w-full gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const text = reply.trim();
                    if (text) run(() => computer.reply(card.goalId, { text }).then(() => setReply("")));
                  }}
                >
                  <input value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Your answer" className="h-8 min-w-0 flex-1 rounded-control border border-field-line bg-raised px-2.5 text-sm outline-none focus:border-brand" />
                  <Button size="sm" type="submit" disabled={busy || !reply.trim()}>
                    Send
                  </Button>
                </form>
              )}
              {youHave && waitingFor === "user_control" && (
                <Button size="sm" disabled={busy} onClick={() => run(() => computer.act("handback"))}>
                  Hand back
                </Button>
              )}
              {openComputer && (
                <Button size="sm" variant="outline" icon="monitor" onClick={openComputer}>
                  Watch
                </Button>
              )}
              <Button size="sm" variant="ghost-muted" icon="square" disabled={busy} onClick={() => run(() => computer.cancel(card.goalId))}>
                {status === "queued" ? "Remove from the line" : "Stop"}
              </Button>
            </div>
          )}
          {!!card.files?.length && <TaskFiles files={card.files} />}
          {error && <p className="mt-1.5 text-xs text-danger-ink">{error}</p>}
        </div>
      </div>
    </CardSurface>
  );
}
