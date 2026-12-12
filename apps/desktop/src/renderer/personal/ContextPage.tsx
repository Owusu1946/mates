import { useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Dialog } from "../components/ui/Dialog.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { TextArea } from "../components/ui/TextField.tsx";
import type { Mate } from "../data/sampleCrew.ts";
import { timeAgo } from "../places/places.logic.ts";
import { usePersonalMemory, type ContextNote } from "./data.ts";

export function ContextPage({ mates, onManage }: { mates: Record<string, Mate>; onManage: () => void }) {
  const memory = usePersonalMemory();
  const [editor, setEditor] = useState<{ id?: string; text: string; category: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const perform = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save that.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const notes = memory.notes.filter((note) => note.text.toLowerCase().includes(filter.trim().toLowerCase()));
  const sections = [
    { title: "Happening now", current: true, description: "Details that matter for a while. Close them when they no longer apply." },
    { title: "About you", current: false, description: "The people, preferences and details your mates carry forward." },
  ];
  const owner = (note: ContextNote) => (note.mateId ? (mates[note.mateId]?.name ?? "Former mate") : "All mates");
  return (
    <div className="flex h-full flex-col animate-fade">
      <header className="workspace-page-header flex h-13 shrink-0 items-center gap-3 border-b border-line px-6">
        <h1 className="min-w-0 flex-1 text-sm font-semibold">Context</h1>
        <Button variant="ghost-muted" size="sm" onClick={onManage}>
          Manage memory
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-8 px-6 py-8">
          <div>
            <h2 className="text-xl font-semibold">What your mates know</h2>
            <div className="mt-4 flex items-center gap-2 rounded-control bg-soft px-3">
              <Icon name="search" size={15} className="text-ink-soft" />
              <input
                aria-label="Search context"
                placeholder="Find a detail"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
            </div>
          </div>
          {memory.settings?.memoryEnabled === false && (
            <p role="status" className="text-sm text-ink-soft">
              Memory is off. You can manage these notes, but your mates won’t use them until you turn it on.
            </p>
          )}
          {(error || memory.error) && (
            <div role="alert" className="text-sm text-danger-ink">
              {error || memory.error}{" "}
              {memory.error && (
                <Button size="xs" variant="ghost" onClick={memory.retry}>
                  Try again
                </Button>
              )}
            </div>
          )}
          {memory.loading ? (
            <div aria-label="Loading context" className="flex flex-col gap-4">
              {[0, 1, 2].map((id) => (
                <div key={id} className="h-16 animate-pulse rounded-surface bg-soft" />
              ))}
            </div>
          ) : memory.error && !memory.notes.length ? null : (
            sections.map((section) => {
              const rows = notes.filter((note) => (note.category === "current") === section.current);
              return (
                <section key={section.title} aria-label={section.title}>
                  <div className="flex items-center gap-3">
                    <h3 className="flex-1 text-sm font-semibold">
                      {section.title} <span className="ml-1 font-normal text-ink-soft">{rows.length}</span>
                    </h3>
                    <Button
                      variant="ghost-muted"
                      size="xs"
                      icon="plus"
                      onClick={() => {
                        setError(null);
                        setEditor({ text: "", category: section.current ? "current" : "other" });
                      }}
                    >
                      Add a note
                    </Button>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-ink-soft">{section.description}</p>
                  {!rows.length && (
                    <p className="py-6 text-sm text-ink-soft">
                      {filter
                        ? "No matching notes."
                        : section.current
                          ? "Nothing current saved yet. Tell your mate what’s going on, or add a note."
                          : "Your mates will learn as you talk. You can add something yourself too."}
                    </p>
                  )}
                  <ul className="mt-3 flex flex-col gap-1">
                    {rows.map((note) => (
                      <li key={note.id} className="group flex items-start gap-3 rounded-surface px-4 py-3 hover:bg-hover-fill">
                        <Icon name={section.current ? "clock" : "brain"} size={16} className="mt-1 shrink-0 text-ink-soft" />
                        <div className="min-w-0 flex-1">
                          <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-6 select-text">{note.text}</p>
                          <p className="mt-1 text-xs text-ink-soft">
                            {owner(note)} · Updated {timeAgo(Date.parse(note.updatedAt), Date.now())}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button
                            size="icon-xs"
                            variant="ghost-muted"
                            icon="edit"
                            aria-label={`Edit ${note.text}`}
                            disabled={busy}
                            onClick={() => {
                              setError(null);
                              setEditor({ id: note.id, text: note.text, category: note.category });
                            }}
                          />
                          <Button
                            size="icon-xs"
                            variant="ghost-muted"
                            icon={section.current ? "check" : "x"}
                            aria-label={section.current ? `No longer current: ${note.text}` : `Forget ${note.text}`}
                            title={section.current ? "No longer current" : "Forget this"}
                            disabled={busy}
                            onClick={() => void perform(() => memory.remove(note.id))}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </div>
      </div>
      <Dialog
        open={Boolean(editor)}
        onOpenChange={(open) => {
          if (!open && !busy) setEditor(null);
        }}
        title={editor?.id ? "Edit context" : "Add context"}
      >
        {editor && (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (busy) return;
              if (await perform(() => memory.save(editor.text.trim(), editor.category, editor.id))) setEditor(null);
            }}
          >
            <TextArea
              label="What should your mates know?"

              disabled={busy}
              rows={4}
              value={editor.text}
              maxLength={500}
              onChange={(event) => setEditor({ ...editor, text: event.target.value })}
            />
            <div className="flex gap-2" aria-label="How long it matters">
              <Button
                type="button"
                size="sm"
                variant={editor.category === "current" ? "secondary" : "ghost"}
                disabled={busy}
                aria-pressed={editor.category === "current"}
                onClick={() => setEditor({ ...editor, category: "current" })}
              >
                For now
              </Button>
              <Button
                type="button"
                size="sm"
                variant={editor.category !== "current" ? "secondary" : "ghost"}
                disabled={busy}
                aria-pressed={editor.category !== "current"}
                onClick={() => setEditor({ ...editor, category: editor.category === "current" ? "other" : editor.category })}
              >
                Lasting detail
              </Button>
            </div>
            {error && (
              <p role="alert" className="text-sm text-danger-ink">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditor(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !editor.text.trim()}>
                {busy ? "Saving…" : "Save note"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
