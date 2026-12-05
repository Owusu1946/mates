import { useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Switch } from "../components/ui/Switch.tsx";
import { TextField } from "../components/ui/TextField.tsx";
import { cn } from "../lib/utils.ts";
import { useFriendActions, useFriendNotes, useFriends } from "../remote/friends.ts";
import { inviteCheck, toNote, type Friend, type FriendNote } from "../remote/friends.logic.ts";
import { checkInvite, grantSummary, INVITE_MESSAGE, timeAgo, type FriendGrants, type InviteCheck } from "./places.logic.ts";

const GRANTS: { key: keyof FriendGrants; label: string; detail: (friend: Friend) => string }[] = [
  { key: "freeTime", label: "See when you're free", detail: (friend) => `${friend.name}'s mate can find a time with your calendar, without the details.` },
  { key: "updates", label: "Pass on updates", detail: (friend) => `${friend.name}'s mate can tell your mates news for you, like a change of plan.` },
  { key: "answers", label: "Get answers from your mate", detail: (friend) => `${friend.name}'s mate can ask your lead mate things it already knows, without asking you.` },
];

const SINCE = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

/** A friend's initial. The API doesn't say which mate they have, so none is shown with it. */
function FriendFace({ friend, size = 34 }: { friend: Friend; size?: number }) {
  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }}>
      <span className="flex size-full items-center justify-center rounded-full bg-hover-fill text-xs font-semibold">{friend.name.charAt(0)}</span>
    </span>
  );
}

type DetailProps = {
  friend: Friend;
  notes: FriendNote[];
  onGrants: (change: Partial<FriendGrants>) => void;
  onNickname: (nickname: string) => void;
  onRemove: () => void;
  onBlock: () => void;
};

function FriendDetail({ friend, notes, onGrants, onNickname, onRemove, onBlock }: DetailProps) {
  const [ending, setEnding] = useState(false);
  // Saved when you leave the field, not on every key.
  const [nickname, setNickname] = useState(friend.nickname);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-6">
      <div className="flex items-center gap-3">
        <FriendFace friend={friend} size={48} />
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">{friend.ownName}</h2>
          <p className="text-xs text-ink-soft">Friends since {SINCE.format(friend.since)}</p>
        </div>
      </div>

      <TextField
        label="What you call them"
        placeholder="Uncle Kofi"
        maxLength={40}
        value={nickname}
        onChange={(event) => setNickname(event.target.value)}
        onBlur={() => nickname.trim() !== friend.nickname && onNickname(nickname)}
      />

      <section className="flex flex-col gap-3">
        <div>
          <h3 className="text-sm font-semibold">Between your mates</h3>
          <p className="text-xs text-ink-soft">What {friend.name}'s mate may do with your mates without asking you. Anything else, your mate asks you first.</p>
        </div>
        {GRANTS.map((grant) => (
          <div key={grant.key} className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm">{grant.label}</div>
              <div className="text-2xs text-ink-soft">{grant.detail(friend)}</div>
            </div>
            <Switch label={grant.label} on={friend.grants[grant.key]} onChange={(on) => onGrants({ [grant.key]: on })} />
          </div>
        ))}
      </section>

      {notes.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Lately</h3>
          {notes.map((note) => (
            <div key={note.id} className={cn("rounded-xl border px-3 py-2.5 text-sm", note.waiting ? "border-caution/40 bg-caution-surface" : "border-line")}>
              {note.text}
              <span className="ms-2 text-2xs text-ink-soft">{timeAgo(note.at, Date.now())}</span>
              {note.detail && <span className="mt-0.5 block text-ink-soft">{note.detail}</span>}
            </div>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-2">
        {ending ? (
          <div className="animate-fade rounded-xl border border-line p-3.5">
            <p className="text-sm">Your mates stop working together. You can connect again later.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={onRemove}>
                Remove friend
              </Button>
              <Button size="sm" variant="ghost" className="text-danger-ink" onClick={onBlock}>
                Block
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEnding(false)}>
                Keep
              </Button>
            </div>
            <p className="mt-2 text-2xs text-ink-soft">Blocking means they can't reach you or connect again. They aren't told.</p>
          </div>
        ) : (
          <Button variant="ghost" size="sm" className="self-start text-danger-ink" onClick={() => setEnding(true)}>
            Remove friend
          </Button>
        )}
      </section>
    </div>
  );
}

/**
 * Friends whose mates can work with yours, as on the phone (apps/mobile/app/(app)/friends.tsx and
 * friend.tsx): requests, your friends and what their mates may do, inviting someone, and each
 * friend's permissions and what passed between your mates.
 */
export function FriendsPage({ myEmail }: { myEmail: string }) {
  const { friends, requests, loading, error: loadError } = useFriends();
  const notesById = useFriendNotes(friends.map((candidate) => candidate.id));
  const actions = useFriendActions();
  const [selected, setSelected] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ check: InviteCheck; linkCopied?: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The one you picked while they're still a friend, else the first.
  const friend = friends.find((candidate) => candidate.id === selected) ?? friends[0];
  const notesOf = (id: string) => (notesById[id] ?? []).map(toNote);

  /** Runs a change; when the API says no, its reason shows under the invite box. */
  const attempt = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    setError(null);
    try {
      return await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
      return undefined;
    }
  };

  const invite = async () => {
    const local = checkInvite(email, myEmail);
    if (local) return setResult({ check: local });
    setSending(true);
    const status = await attempt(() => actions.inviteByEmail(email));
    setSending(false);
    if (!status) return;
    if (status === "sent") setEmail("");
    setResult({ check: inviteCheck(status) });
  };

  // Not on Mates yet: a link they can open anywhere, copied to send however you like.
  const sendLink = async () => {
    const link = await attempt(() => actions.createLink());
    if (!link) return;
    await navigator.clipboard.writeText(link.message).catch(() => undefined);
    setResult({ check: "notOnMates", linkCopied: true });
  };

  return (
    <div className="flex h-full min-w-0 animate-fade flex-col">
        <header className="workspace-page-header flex h-13 shrink-0 flex-col justify-center border-b border-line px-4">
          <h2 className="text-sm font-semibold">Friends</h2>
          <p className="truncate text-xs text-ink-soft">Your mates, working with your friends'</p>
        </header>
      <div className="flex min-h-0 flex-1">
      <aside className="flex w-80 shrink-0 flex-col border-r border-line">

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-2">
          {requests.length > 0 && (
            <section className="flex flex-col gap-1">
              <h3 className="px-2.5 text-2xs font-medium text-ink-soft">Requests</h3>
              {requests.map((request) => (
                <div key={request.code} className="flex flex-col gap-2 rounded-xl bg-soft px-3 py-2.5">
                  <p className="text-sm">
                    <span className="font-medium">{request.name}</span> wants your mates to work with theirs.
                  </p>
                  <div className="flex gap-1.5">
                    <Button
                      size="xs"
                      onClick={async () => {
                        const added = await attempt(() => actions.accept(request.code));
                        if (added) setSelected(added.friendUserId);
                      }}
                    >
                      Accept
                    </Button>
                    <Button size="xs" variant="ghost" onClick={() => void attempt(() => actions.decline(request.code))}>
                      Decline
                    </Button>
                  </div>
                </div>
              ))}
            </section>
          )}

          <section className="flex flex-col gap-0.5">
            {loading && [0, 1].map((row) => <div key={row} className="h-14 animate-pulse rounded-xl bg-soft" />)}
            {friends.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                aria-current={candidate.id === friend?.id ? "true" : undefined}
                onClick={() => setSelected(candidate.id)}
                className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-left outline-none transition-colors hover:bg-hover-fill focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand aria-[current=true]:bg-soft"
              >
                <FriendFace friend={candidate} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium">{candidate.name}</span>
                    {notesOf(candidate.id).some((note) => note.waiting) && <span className="size-1.5 shrink-0 rounded-full bg-caution" aria-label="Waiting for you" />}
                  </span>
                  <span className="block truncate text-xs text-ink-soft">{grantSummary(candidate.grants)}</span>
                </span>
              </button>
            ))}
          </section>

          <form
            className="mt-auto flex flex-col gap-2 rounded-xl border border-line p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void invite();
            }}
          >
            <h3 className="text-sm font-semibold">Invite a friend</h3>
            <div className="flex gap-1.5">
              <input
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setResult(null);
                }}
                type="email"
                placeholder="Their email"
                aria-label="Their email"
                className="h-8 min-w-0 flex-1 rounded-control border border-field-line bg-raised px-2.5 text-sm outline-none focus:border-brand"
              />
              <Button size="sm" type="submit" disabled={!email.trim() || sending}>
                Send
              </Button>
            </div>
            {result && (
              <div className="animate-fade text-xs">
                <p className={result.check === "ok" ? "text-ok-ink" : "text-ink-soft"}>{INVITE_MESSAGE[result.check]}</p>
                {result.check === "notOnMates" && (
                  <Button size="xs" variant="outline" className="mt-1.5" onClick={() => void sendLink()}>
                    {result.linkCopied ? "Link copied" : "Send a link"}
                  </Button>
                )}
              </div>
            )}
            {error && <p className="animate-fade text-xs text-danger-ink">{error}</p>}
            <p className="text-2xs text-ink-soft">Add someone already on Mates by email.</p>
          </form>
        </div>
      </aside>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        {friend ? (
          <FriendDetail
            key={friend.id}
            friend={friend}
            notes={notesOf(friend.id)}
            onGrants={(change) => void attempt(() => actions.setGrants(friend.id, change))}
            onNickname={(nickname) => void attempt(() => actions.setNickname(friend.id, nickname))}
            onRemove={() => void attempt(() => actions.remove(friend.id)).then(() => setSelected(null))}
            onBlock={() => void attempt(() => actions.block(friend.id)).then(() => setSelected(null))}
          />
        ) : (
          !loading && <p className="py-20 text-center text-sm text-ink-soft">{loadError ?? "No friends yet. Invite someone, and your mates can plan things with theirs."}</p>
        )}
      </div>
      </div>
    </div>
  );
}
