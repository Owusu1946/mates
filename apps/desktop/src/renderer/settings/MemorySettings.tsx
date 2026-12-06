import { useEffect, useId, useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Menu, MenuItem, MenuSeparator } from "../components/ui/Menu.tsx";
import { Switch } from "../components/ui/Switch.tsx";
import type { Mate } from "../data/sampleCrew.ts";
import { cn } from "../lib/utils.ts";
import { timeAgo } from "../places/places.logic.ts";
import { MAX_BIO_CHARS, useAbout, useSaveAbout } from "../remote/about.ts";
import {
  editMemory,
  forgetAllMemories,
  FORGET_AFTER_MS,
  forgetMemory,
  restoreMemory,
  shareMemory,
  useMemories,
} from "./memories.ts";
import {
  cleanMemoryText,
  exportMemories,
  groupMemories,
  MAX_MEMORY_CHARS,
  searchMemories,
  sourceLabel,
  type Memory,
} from "./memory.logic.ts";
import { setPreference, usePreferences } from "./preferences.ts";
import { Group, Row, SettingsPage } from "./SettingsParts.tsx";

const categoryLabel = (category: string) => category.replace(/[_-]+/g, " ");
const UPDATED = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Browse a compact index and inspect one memory at a time, using the existing memory store. */
export function MemorySettings({ mates }: { mates: Mate[] }) {
  const { memory: settings } = usePreferences();
  const memories = useMemories();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [forgotten, setForgotten] = useState<Memory | null>(null);
  // Undo lasts as long as the forget waits before reaching the server (memories.ts).
  useEffect(() => {
    if (!forgotten) return;
    const timer = setTimeout(() => setForgotten(null), FORGET_AFTER_MS);
    return () => clearTimeout(timer);
  }, [forgotten]);
  const [confirmAll, setConfirmAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const detailId = useId();
  const controlsId = useId();
  const rows = groupMemories(
    searchMemories(memories, search),
    mates.map((mate) => mate.id),
  ).flatMap((section) => section.rows);
  const selected = rows.find((memory) => memory.id === selectedId) ?? rows[0];
  const ownerOf = (memory: Memory) =>
    memory.mateId
      ? (mates.find((mate) => mate.id === memory.mateId)?.name ?? "Former mate")
      : "All mates";
  const forget = (memory: Memory) => {
    forgetMemory(memory.id);
    setForgotten(memory);
  };
  const exported = () => exportMemories(memories, mates, Date.now());
  const copy = () => {
    if (copied) return;
    void navigator.clipboard.writeText(exported().text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };
  const download = () => {
    const { text, filename } = exported();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  return (
    <SettingsPage
      title="Memory"
      description="What your mates know about you."
      className="max-w-3xl"
      actions={
        <Button
          size="sm"
          variant="ghost-muted"
          aria-expanded={controlsOpen}
          aria-controls={controlsId}
          onClick={() => setControlsOpen((open) => !open)}
        >
          Controls <Icon name={controlsOpen ? "chevronDown" : "chevronRight"} size={13} />
        </Button>
      }
    >
      {controlsOpen && (
        <div id={controlsId} className="flex flex-col gap-5">
          <Group>
            <Row label="Use saved memories" hint="Your mates can use what’s saved here">
              <Switch
                label="Use saved memories"
                on={settings.enabled}
                onChange={(enabled) => setPreference("memory", { enabled })}
              />
            </Row>
            <Row label="Save useful details" hint="Remember useful details from your chats">
              <Switch
                label="Save useful details"
                on={settings.saveAutomatically}
                disabled={!settings.enabled}
                onChange={(saveAutomatically) => setPreference("memory", { saveAutomatically })}
              />
            </Row>
            <Row label="Refer to past chats" hint="Look back when more context would help">
              <Switch
                label="Refer to past chats"
                on={settings.referenceChats}
                disabled={!settings.enabled}
                onChange={(referenceChats) => setPreference("memory", { referenceChats })}
              />
            </Row>
          </Group>
        </div>
      )}

      <AboutYou />

      {!settings.enabled && (
        <p role="status" className="text-xs text-ink-soft">
          Memory is off. You can still review and manage what’s saved here.
        </p>
      )}

      <section className="memory-workspace flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="flex-1 text-xs font-medium text-ink-soft">
            Saved memories <span className="tabular-nums">{memories.length}</span>
          </h3>
          {confirmAll ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span>Forget everything? This can’t be undone.</span>
              <Button size="xs" variant="ghost" onClick={() => setConfirmAll(false)}>
                Keep
              </Button>
              <Button
                size="xs"
                variant="outline"
                className="text-danger-ink"
                onClick={() => {
                  forgetAllMemories();
                  setConfirmAll(false);
                  setForgotten(null);
                }}
              >
                Delete all
              </Button>
            </div>
          ) : (
            memories.length > 0 && (
              <Menu
                align="end"
                trigger={
                  <Button size="xs" variant="ghost-muted" aria-label="Memory options">
                    {copied ? "Copied" : "Export"}
                    <Icon name="more" />
                  </Button>
                }
              >
                <MenuItem icon="copy" onClick={copy}>
                  Copy as text
                </MenuItem>
                <MenuItem icon="file" onClick={download}>
                  Save as a file
                </MenuItem>
                <MenuSeparator />
                <MenuItem icon="x" className="text-danger-ink" onClick={() => setConfirmAll(true)}>
                  Delete all…
                </MenuItem>
              </Menu>
            )
          )}
        </div>
        {memories.length > 0 && (
          <label className="flex h-9 items-center gap-2 rounded-lg border border-field-line bg-canvas px-3 focus-within:ring-2 focus-within:ring-brand/20">
            <Icon name="search" size={15} className="text-ink-soft" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && search) {
                  event.stopPropagation();
                  setSearch("");
                }
              }}
              placeholder="Search memories"
              aria-label="Search memories"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-soft/80"
            />
            {search && (
              <Button
                size="icon-xs"
                variant="ghost-muted"
                icon="x"
                aria-label="Clear search"
                onClick={() => setSearch("")}
              />
            )}
          </label>
        )}
        {forgotten && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-lg bg-soft px-3 py-2 text-xs"
          >
            <span className="min-w-0 flex-1 truncate">Memory forgotten.</span>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                restoreMemory(forgotten);
                setSelectedId(forgotten.id);
                setForgotten(null);
              }}
            >
              Undo
            </Button>
          </div>
        )}
        {memories.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <Icon name="brain" size={24} className="text-ink-soft" />
            <p className="text-sm font-medium">Nothing saved yet</p>
            <p className="max-w-72 text-xs text-ink-soft">
              Tell a mate “remember that…”, or just chat. They’ll keep what’s useful.
            </p>
          </div>
        ) : !selected ? (
          <p role="status" className="py-8 text-center text-sm text-ink-soft">
            No memories match “{search.trim()}”.
          </p>
        ) : (
          <div className="memory-columns">
            <ul
              aria-label="Saved memories"
              className="memory-index flex min-w-0 flex-col gap-1 overflow-y-auto overscroll-contain"
            >
              {rows.map((memory) => (
                <li key={memory.id}>
                  <button
                    type="button"
                    aria-pressed={memory.id === selected.id}
                    aria-controls={detailId}
                    onClick={() => setSelectedId(memory.id)}
                    className="flex w-full flex-col gap-1 rounded-lg px-3 py-2.5 text-left outline-none transition-colors hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand aria-pressed:bg-soft"
                  >
                    <span className="line-clamp-2 text-sm wrap-anywhere">{memory.text}</span>
                    <span className="text-2xs text-ink-soft">
                      <span className="capitalize">{categoryLabel(memory.category)}</span> ·{" "}
                      {ownerOf(memory)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <MemoryDetail
              key={selected.id}
              id={detailId}
              memory={selected}
              owner={ownerOf(selected)}
              onForget={() => forget(selected)}
            />
          </div>
        )}
      </section>
    </SettingsPage>
  );
}

/** "About you": what you told your mates in your own words, editable as on the phone's Memory screen. */
function AboutYou() {
  const { about, loading, error, retry } = useAbout();
  const save = useSaveAbout();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Clearing it: the memories it produced stay unless you say otherwise.
  const [clearing, setClearing] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const bio = about?.bio ?? "";
  const close = () => {
    setDraft(null);
    setClearing(false);
    setFailed(null);
  };
  const submit = async (input: { bio: string; forgetLearned?: boolean }) => {
    setSaving(true);
    setFailed(null);
    try {
      const result = await save(input);
      close();
      setSaved(result.bio ? "Saved. Your mates will keep this in mind." : "Cleared.");
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : "Couldn’t save that. Try again.");
    } finally {
      setSaving(false);
    }
  };
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(null), 3000);
    return () => clearTimeout(timer);
  }, [saved]);

  if (draft !== null) {
    const trimmed = draft.trim();
    return (
      <Group title="About you" description="Your work, your people and how you like things done.">
        <div className="flex flex-col gap-2 p-3">
          <textarea
            autoFocus
            aria-label="About you"
            value={draft}
            maxLength={MAX_BIO_CHARS}
            placeholder="I work as… The people who matter most to me are… I’d love help with…"
            onChange={(event) => {
              setDraft(event.target.value);
              setClearing(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                close();
              }
            }}
            className="min-h-32 w-full resize-y rounded-lg border border-field-line bg-canvas p-3 text-sm leading-relaxed outline-none placeholder:text-ink-soft/80 focus:ring-2 focus:ring-brand/20"
          />
          {failed && (
            <p role="alert" className="text-xs text-danger-ink">
              {failed}
            </p>
          )}
          {clearing ? (
            <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
              <span className="flex-1">Clear what you shared? Your mates can also forget what they learned from it.</span>
              <Button size="xs" variant="ghost" disabled={saving} onClick={() => setClearing(false)}>
                Cancel
              </Button>
              <Button size="xs" variant="ghost" loading={saving} onClick={() => void submit({ bio: "" })}>
                Keep what they learned
              </Button>
              <Button size="xs" variant="outline" className="text-danger-ink" disabled={saving} onClick={() => void submit({ bio: "", forgetLearned: true })}>
                Forget that too
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className={cn("flex-1 text-2xs text-ink-soft", draft.length < MAX_BIO_CHARS - 200 && "invisible")}>
                {draft.length}/{MAX_BIO_CHARS}
              </span>
              <Button size="xs" variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button
                size="xs"
                loading={saving}
                disabled={trimmed === bio.trim()}
                onClick={() => (!trimmed && bio.trim() ? setClearing(true) : void submit({ bio: trimmed }))}
              >
                Save
              </Button>
            </div>
          )}
        </div>
      </Group>
    );
  }
  return (
    <Group title="About you" description="What you told your mates about yourself.">
      {loading ? (
        <Row label="Loading…" />
      ) : error ? (
        <Row label="Couldn’t load what you shared." hint={error}>
          <Button size="xs" variant="ghost" onClick={retry}>
            Try again
          </Button>
        </Row>
      ) : (
        <Row
          label={
            bio ? (
              <p className="line-clamp-6 whitespace-pre-wrap wrap-anywhere select-text">{bio}</p>
            ) : (
              <span className="text-ink-soft">Tell your mates about your work, your people and how you like things done.</span>
            )
          }
          hint={saved ?? undefined}
        >
          <Button size="xs" variant="ghost" onClick={() => setDraft(bio)}>
            {bio ? "Edit" : "Add"}
          </Button>
        </Row>
      )}
    </Group>
  );
}

function MemoryDetail({
  id,
  memory,
  owner,
  onForget,
}: {
  id: string;
  memory: Memory;
  owner: string;
  onForget: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(memory.text);
  const clean = cleanMemoryText(draft);
  const save = () => {
    if (!clean) return;
    if (clean !== memory.text) editMemory(memory.id, clean);
    setEditing(false);
  };
  return (
    <section
      id={id}
      aria-label="Memory details"
      className="memory-detail flex min-w-0 flex-col items-start gap-5 px-1 py-2"
    >
      <span className="rounded-md bg-soft px-2 py-1 text-2xs text-ink-soft capitalize">
        {categoryLabel(memory.category)}
      </span>
      {editing ? (
        <div className="flex w-full flex-col gap-2">
          <textarea
            autoFocus
            aria-label="Edit memory"
            value={draft}
            maxLength={MAX_MEMORY_CHARS}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                setEditing(false);
              } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                save();
              }
            }}
            className="min-h-28 w-full resize-y rounded-lg border border-field-line bg-canvas p-3 text-sm leading-relaxed outline-none focus:ring-2 focus:ring-brand/20"
          />
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "flex-1 text-2xs text-ink-soft",
                draft.length < MAX_MEMORY_CHARS - 50 && "invisible",
              )}
            >
              {draft.length}/{MAX_MEMORY_CHARS}
            </span>
            <Button size="xs" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="xs" disabled={!clean} onClick={save}>
              Save changes
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-base leading-relaxed whitespace-pre-wrap wrap-anywhere select-text">
          {memory.text}
        </p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
        <dt className="text-ink-soft">Used by</dt>
        <dd>{owner}</dd>
        <dt className="text-ink-soft">Source</dt>
        <dd>{sourceLabel(memory.source)}</dd>
        <dt className="text-ink-soft">Updated</dt>
        <dd title={UPDATED.format(memory.updatedAt)}>{timeAgo(memory.updatedAt, Date.now())}</dd>
      </dl>
      {!editing && (
        <div className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="secondary"
            icon="edit"
            onClick={() => {
              setDraft(memory.text);
              setEditing(true);
            }}
          >
            Edit
          </Button>
          <Button size="sm" variant="ghost" className="text-danger-ink" onClick={onForget}>
            Forget
          </Button>
          {memory.mateId && (
            <Button size="sm" variant="ghost-muted" onClick={() => shareMemory(memory.id)}>
              Share with all mates
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
