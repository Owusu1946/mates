import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/account.ts";
import { sourcesOf } from "../chat/citations.logic.ts";
import { MarkdownText } from "../chat/MarkdownText.tsx";
import { MateAvatar } from "../chat/MateAvatar.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Kbd, MOD } from "../components/ui/Kbd.tsx";
import type { Crew } from "../data/toDesktop.logic.ts";
import { cn } from "../lib/utils.ts";
import { MATE_PALETTE } from "../theme/matePalette.ts";
import { uploadAttachment } from "../remote/attachments.ts";
import { useCrew } from "../remote/crew.ts";
import { useRunWatch } from "../remote/runWatch.ts";
import { useChatActions } from "../remote/send.ts";
import { useThread } from "../remote/thread.ts";
import { joinDictation } from "../voice/dictation.logic.ts";
import { LiveDictationText, LiveMeter } from "../voice/LiveDictationParts.tsx";
import { MicButton } from "../voice/MicButton.tsx";
import { useLiveDictation } from "../voice/useLiveDictation.ts";
import { chatOfMate, defaultMate, latestExchange, matchMates, mentionQuery, screenFiles, wantsScreen, withoutMention } from "./summonInput.logic.ts";

/** Open Mates on this mate's chat (what you asked here is already in it); null just brings Mates forward. */
export type SummonHandoff = { mateId: string | null };

type SummonPanelProps = {
  /** Starts a fresh conversation (Escape after an answer, or after Open in Mates). */
  onReset: () => void;
  /** Escape with nothing to clear: the pill hides, the notch closes. */
  onHide: () => void;
  onOpenInMates: (handoff: SummonHandoff) => void;
  /** Changes each time the surface opens, so the cursor is ready in the field. */
  focusSignal: number;
};

const REMEMBERED = "mates:summon-mate";
const remembered = () => {
  try {
    return localStorage.getItem(REMEMBERED);
  } catch {
    return null;
  }
};
const remember = (mateId: string) => {
  try {
    localStorage.setItem(REMEMBERED, mateId);
  } catch {
    // Not remembered; the lead is asked next time.
  }
};

const MAX_IMAGES = 4;
/** Keep watching ends on its own after this long without a question. */
const WATCH_IDLE_MS = 5 * 60_000;

/**
 * What the summon bar holds, wherever it's shown: the floating pill (SummonBar) or the MacBook
 * notch. Ask the mate you asked last (or `@` another); what you ask goes into that mate's own chat
 * and the answer streams in underneath, from that chat, so Open in Mates is just that chat. Paste
 * an image to ask about it.
 */
export function SummonPanel(props: SummonPanelProps) {
  const live = useCrew();
  if (!live.crew) {
    return (
      <div className="flex h-14 items-center gap-3 px-4 text-sm text-ink-soft">
        {live.error ? (
          <>
            <span className="flex-1">{live.error}</span>
            <Button size="sm" variant="ghost" onClick={live.refresh}>
              Try again
            </Button>
          </>
        ) : (
          <span className="shimmer">Getting your mates…</span>
        )}
      </div>
    );
  }
  return <Asker crew={live.crew} {...props} />;
}

type Image = { file: File; url: string };

function Asker({ crew, onReset, onHide, onOpenInMates, focusSignal }: SummonPanelProps & { crew: Crew }) {
  const [mateId, setMateId] = useState(() => defaultMate(crew.mates.map((mate) => mate.id), remembered(), crew.leadId));
  const [draft, setDraft] = useState("");
  const [picked, setPicked] = useState(0);
  const [images, setImages] = useState<Image[]>([]);
  const [asked, setAsked] = useState<string | null>(null);
  // The eye: look at your screen when you send. A question about the screen turns it on, unless you've set it yourself.
  const [look, setLook] = useState(false);
  const [lookSet, setLookSet] = useState(false);
  // Keep watching: the eye stays on from one question to the next, glowing even while the bar is hidden.
  const [watching, setWatching] = useState(false);
  const [lastAsk, setLastAsk] = useState(0);
  const stopWatching = () => {
    setWatching(false);
    setLook(false);
    setLookSet(false);
  };
  useEffect(() => {
    if (!watching) return;
    const timer = setTimeout(stopWatching, WATCH_IDLE_MS);
    return () => clearTimeout(timer);
  }, [watching, lastAsk]);
  const input = useRef<HTMLInputElement>(null);
  const mate = crew.mates.find((candidate) => candidate.id === mateId);
  const chat = mateId ? chatOfMate(crew.chats, mateId) : undefined;

  // Each time the bar opens, the cursor is ready in the field.
  useEffect(() => {
    input.current?.focus();
  }, [focusSignal]);

  // While the eye is on and the bar is up, the screen's edges glow in the mate's colour: it can look.
  const tint = mate ? MATE_PALETTE[mate.color][1] : "#0a84ff";
  const name = mate?.name ?? "";
  useEffect(() => {
    const update = () => window.mates.screen.glow({ state: watching ? "watching" : look && document.hasFocus() ? "armed" : "off", tint, name });
    update();
    window.addEventListener("blur", update);
    window.addEventListener("focus", update);
    return () => {
      window.removeEventListener("blur", update);
      window.removeEventListener("focus", update);
      window.mates.screen.glow({ state: "off", tint, name });
    };
  }, [look, watching, tint, name]);

  const mention = mentionQuery(draft);
  const choices = mention === null ? [] : matchMates(crew.mates, mention);
  const choice = Math.min(picked, Math.max(0, choices.length - 1));
  const pickMate = (id: string) => {
    setMateId(id);
    setPicked(0);
    setAsked(null);
    setDraft(withoutMention(draft));
  };
  const clearImages = () => {
    for (const image of images) URL.revokeObjectURL(image.url);
    setImages([]);
  };
  const reset = () => {
    setAsked(null);
    setDraft("");
    clearImages();
    stopWatching();
    onReset();
  };

  if (!mate || !chat) {
    return <p className="flex h-14 items-center px-4 text-sm text-ink-soft">Make a mate in Mates first, then ask them from here.</p>;
  }

  return (
    <Conversation
      key={chat.id}
      chatId={chat.id}
      mate={mate}
      draft={draft}
      setDraft={(text) => {
        setDraft(text);
        setPicked(0);
        if (!lookSet && wantsScreen(text)) setLook(true);
      }}
      look={look}
      setLook={(on) => {
        setLook(on);
        setLookSet(true);
        if (!on) setWatching(false);
      }}
      watching={watching}
      setWatching={(on) => {
        if (!on) return stopWatching();
        setWatching(true);
        setLook(true);
        setLookSet(true);
        setLastAsk(Date.now());
      }}
      images={images}
      addImages={(files) => setImages((current) => [...current, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, MAX_IMAGES))}
      removeImage={(url) => {
        URL.revokeObjectURL(url);
        setImages((current) => current.filter((image) => image.url !== url));
      }}
      asked={asked}
      onAsked={(question) => {
        setAsked(question);
        setDraft("");
        clearImages();
        setLastAsk(Date.now());
        // While watching, the next question looks again too.
        if (!watching) {
          setLook(false);
          setLookSet(false);
        }
        remember(mate.id);
      }}
      mentions={{ choices, choice, setPicked, pickMate }}
      input={input}
      onReset={reset}
      onHide={onHide}
      onOpenInMates={() => onOpenInMates({ mateId: mate.id })}
    />
  );
}

type ConversationProps = {
  chatId: string;
  mate: Crew["mates"][number];
  draft: string;
  setDraft: (text: string) => void;
  look: boolean;
  setLook: (on: boolean) => void;
  watching: boolean;
  setWatching: (on: boolean) => void;
  images: Image[];
  addImages: (files: File[]) => void;
  removeImage: (url: string) => void;
  asked: string | null;
  onAsked: (question: string) => void;
  mentions: { choices: Crew["mates"]; choice: number; setPicked: (index: number) => void; pickMate: (id: string) => void };
  input: React.RefObject<HTMLInputElement | null>;
  onReset: () => void;
  onHide: () => void;
  onOpenInMates: () => void;
};

function Conversation({ chatId, mate, draft, setDraft, look, setLook, watching, setWatching, images, addImages, removeImage, asked, onAsked, mentions, input, onReset, onHide, onOpenInMates }: ConversationProps) {
  const { getToken } = useAuth();
  const thread = useThread(chatId, mate.id);
  const actions = useChatActions(chatId);
  useRunWatch(chatId);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<{ message: string; screenAccess?: boolean } | null>(null);
  // What the mate saw of your screen for the latest question, shown small above its answer.
  const [shot, setShot] = useState<string | null>(null);
  useEffect(() => () => void (shot && URL.revokeObjectURL(shot)), [shot]);
  const [copied, setCopied] = useState(false);

  const exchange = latestExchange(thread.rows, asked);
  const replies = exchange?.replies ?? [];
  const working = uploading || (asked !== null && !exchange?.question.failed && (replies.length === 0 || replies.some((row) => row.live)));
  const answer = replies.map((row) => row.text).filter(Boolean).join("\n\n");
  const cards = replies.flatMap((row) => row.cards ?? []);
  const sources = sourcesOf(cards);
  // Cards in the reply (an approval, a page) are better in the app; the bar says there's something.
  const extras = cards.filter((card) => card.type !== "activity" && card.type !== "sources" && card.type !== "consult" && card.type !== "screenMarks").length;
  // The mate's marks on your screen, drawn once as its reply brings them.
  const pointing = cards.find((card) => card.type === "screenMarks");
  const pointKey = pointing ? `${exchange?.question.id}:${JSON.stringify(pointing.point)}` : null;
  const [pointed, setPointed] = useState<{ key: string; result: Awaited<ReturnType<typeof window.mates.screen.point>> | null } | null>(null);
  useEffect(() => {
    if (!pointing || !pointKey || pointed?.key === pointKey) return;
    setPointed({ key: pointKey, result: null });
    void window.mates.screen.point(pointing.point).then((result) => setPointed({ key: pointKey, result }));
  }, [pointKey, pointing, pointed]);
  const pointNote = !pointed?.result || pointed.key !== pointKey ? null : "error" in pointed.result
    ? pointed.result.error === "moved" ? "That window isn’t in front any more, so the marks would be in the wrong place. Ask again to see it." : null
    : pointed.result.steps ? "The steps are on your screen. Next walks them." : "Marked on your screen.";
  const step = replies.find((row) => row.live)?.step;
  const { choices, choice, setPicked, pickMate } = mentions;

  // Your voice: hold Space to talk and let go to send, or the mic to talk hands-free and Enter to send.
  const dictation = useLiveDictation();
  const holding = useRef(false);
  useEffect(() => {
    const drop = () => {
      if (!holding.current) return;
      holding.current = false;
      dictation.cancel();
    };
    window.addEventListener("blur", drop);
    return () => window.removeEventListener("blur", drop);
  });
  const sendSpoken = (said: string) => {
    const text = joinDictation(draft, said);
    if (text.trim()) void send(text);
  };

  const send = async (spoken?: string) => {
    const text = (spoken ?? draft).trim();
    if ((!text && !images.length && !look) || working) return;
    setError(null);
    const files = images.map((image) => image.file);
    let seen: string | null = null;
    if (look && files.length > MAX_IMAGES - 2) {
      setError({ message: "With the eye on, add up to two pictures." });
      return;
    }
    if (look) {
      // Captured now: the window you were in, the screen around it, and what they are. The bar is never in it.
      const capture = await window.mates.screen.capture();
      if ("error" in capture) {
        setError(
          capture.error === "permission"
            ? { message: "Mates needs Screen Recording access to see your screen.", screenAccess: true }
            : capture.error === "private"
              ? { message: `Mates doesn’t look while ${capture.app} is in front. Use Area to share part of the screen.` }
              : { message: "Couldn’t see your screen. Try again." },
        );
        return;
      }
      const screen = screenFiles(capture, MAX_IMAGES - files.length);
      files.push(...screen);
      seen = URL.createObjectURL(screen[0]!);
    }
    let attachments: { id: string }[] = [];
    if (files.length) {
      setUploading(true);
      try {
        attachments = (await Promise.all(files.map((file) => uploadAttachment(() => getToken(), file, file.name || "image.png")))).map((uploaded) => ({ id: uploaded.id }));
      } catch (cause) {
        setError({ message: cause instanceof Error ? cause.message : "Couldn’t attach that image." });
        setUploading(false);
        if (seen) URL.revokeObjectURL(seen);
        return;
      }
      setUploading(false);
    }
    setShot(seen);
    const question = text || (look ? "What's on my screen?" : "What's in this image?");
    onAsked(question);
    await actions.send(question, { attachments });
  };

  // Area: drag over part of the screen, and it's added like a pasted picture.
  const pickArea = async () => {
    setError(null);
    const picked = await window.mates.screen.area();
    input.current?.focus();
    if ("shot" in picked) addImages([new File([picked.shot.data], picked.shot.name, { type: "image/jpeg" })]);
    else if ("error" in picked) setError(picked.error === "permission" ? { message: "Mates needs Screen Recording access to see your screen.", screenAccess: true } : { message: "Couldn’t capture that area. Try again." });
  };

  const copy = async () => {
    await navigator.clipboard.writeText(answer).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <>
      <div className="flex h-14 items-center gap-3 px-4">
        <MateAvatar mate={{ ...mate, status: dictation.active ? "listening" : working ? "working" : "idle" }} size={28} />
        {dictation.active && (
          <>
            <LiveMeter dictation={dictation} />
            <LiveDictationText dictation={dictation} before={draft} className="min-w-0 flex-1 truncate text-[15px]" />
          </>
        )}
        <input
          ref={input}
          value={draft}
          placeholder={`Ask ${mate.name}…  @ for another mate, hold Space to talk`}
          aria-label={`Ask ${mate.name}`}
          // Kept focused while you talk, so letting go of Space and Enter reach it.
          className={cn("min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-soft", dictation.active && "sr-only")}
          onChange={(event) => setDraft(event.target.value)}
          onPaste={(event) => {
            const files = [...event.clipboardData.files].filter((file) => file.type.startsWith("image/"));
            if (!files.length) return;
            event.preventDefault();
            addImages(files);
          }}
          onKeyUp={(event) => {
            if (event.key === " " && holding.current) {
              holding.current = false;
              void dictation.stop().then(sendSpoken);
            }
          }}
          onKeyDown={(event) => {
            if (dictation.active) {
              // Talking: Escape drops it, Enter sends what you said (hands-free); everything else waits.
              event.preventDefault();
              if (event.key === "Escape") {
                holding.current = false;
                dictation.cancel();
              } else if (event.key === "Enter" && !holding.current) void dictation.stop().then(sendSpoken);
              return;
            }
            if (event.key === " " && !draft && !working && !event.repeat) {
              // Space in an empty field holds to talk; there's nothing to type a space after.
              event.preventDefault();
              holding.current = true;
              dictation.start();
              return;
            }
            if (choices.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              setPicked((choice + (event.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length);
            } else if (choices.length && (event.key === "Enter" || event.key === "Tab")) {
              event.preventDefault();
              pickMate(choices[choice]!.id);
            } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              onOpenInMates();
            } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            } else if (event.key === "Escape") {
              event.preventDefault();
              if (working && !uploading) void actions.stop();
              else if (watching) setWatching(false);
              else if (asked !== null || draft || images.length) {
                window.mates.screen.clearPoint();
                onReset();
              } else onHide();
            }
          }}
        />
        <Button
          size="icon-xs"
          variant={look ? "secondary" : "ghost-muted"}
          icon="eye"
          aria-pressed={look}
          aria-label={look ? "Don’t look at my screen" : "Look at my screen"}
          title={look ? "Mates will see your screen when you send" : "Look at my screen"}
          className={cn(look && "text-brand")}
          onClick={() => setLook(!look)}
        />
        <Button size="icon-xs" variant="ghost-muted" icon="area" aria-label="Ask about part of the screen" title="Area: drag over part of the screen" disabled={working || images.length >= MAX_IMAGES} onClick={() => void pickArea()} />
        {dictation.active ? (
          <Kbd>{holding.current ? "Space" : "↵"}</Kbd>
        ) : working ? (
          <Kbd>Esc</Kbd>
        ) : draft || images.length ? (
          <Kbd>↵</Kbd>
        ) : (
          <MicButton
            onStart={() => {
              dictation.start();
              input.current?.focus();
            }}
          />
        )}
      </div>
      {dictation.error && !dictation.active && <p className="border-t border-line px-5 py-2 text-xs text-danger-ink">{dictation.error}</p>}
      {look && !working && (
        <div className="flex animate-fade items-center gap-3 border-t border-line py-1.5 ps-5 pe-3">
          <p className="min-w-0 flex-1 text-xs text-ink-soft">
            {watching ? `${mate.name} looks again each time you ask, until you stop or 5 minutes pass without a question.` : `${mate.name} will see the window you’re in and the screen around it when you send. The bar isn’t in it.`}
          </p>
          <Button size="xs" variant={watching ? "secondary" : "ghost-muted"} aria-pressed={watching} className={cn("shrink-0", watching && "text-brand")} onClick={() => setWatching(!watching)}>
            {watching ? "Stop watching" : "Keep watching"}
          </Button>
        </div>
      )}

      {images.length > 0 && (
        <div className="flex gap-2 border-t border-line px-4 py-2.5">
          {images.map((image) => (
            <span key={image.url} className="group relative">
              <img src={image.url} alt="" className="size-12 rounded-lg border border-line object-cover" />
              <button
                type="button"
                aria-label="Remove image"
                onClick={() => removeImage(image.url)}
                className="absolute -top-1.5 -right-1.5 hidden size-5 place-items-center rounded-full bg-ink text-canvas group-hover:grid focus-visible:grid"
              >
                <Icon name="x" size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {choices.length > 0 && (
        <div role="listbox" aria-label="Mates" className="border-t border-line p-1.5">
          {choices.map((candidate, index) => (
            <div
              key={candidate.id}
              role="option"
              aria-selected={index === choice}
              onMouseMove={() => setPicked(index)}
              onMouseDown={(event) => {
                event.preventDefault();
                pickMate(candidate.id);
              }}
              className={cn("flex h-9 cursor-default items-center gap-2.5 rounded-xl px-2.5 text-sm", index === choice && "bg-hover-fill")}
            >
              <MateAvatar mate={{ ...candidate, status: "idle" }} size={18} />
              <span className="flex-1">{candidate.name}</span>
              <span className="text-xs text-ink-soft">{candidate.role}</span>
            </div>
          ))}
        </div>
      )}

      {(asked !== null || error) && (
        <>
          <div className="max-h-80 overflow-y-auto border-t border-line px-5 py-4">
            {asked !== null && (
              <p className="flex items-center gap-2 text-xs text-ink-soft">
                {shot && <img src={shot} alt="Your screen, as the mate saw it" className="h-7 rounded border border-line" />}
                <span className="truncate">{asked}</span>
              </p>
            )}
            {error ? (
              <p className="mt-2 flex items-center gap-3 text-sm text-danger-ink">
                {error.message}
                {error.screenAccess && (
                  <Button size="xs" variant="outline" onClick={() => window.mates.screen.openSettings()}>
                    Allow screen access
                  </Button>
                )}
              </p>
            ) : exchange?.question.failed ? (
              <p className="mt-2 flex items-center gap-3 text-sm text-danger-ink">
                {exchange.question.failedReason ?? "That didn’t go."}
                <Button size="xs" variant="outline" onClick={() => void actions.retry(exchange.question.id)}>
                  Try again
                </Button>
              </p>
            ) : answer ? (
              <div className="mt-2 text-[15px] leading-relaxed select-text">
                <MarkdownText text={answer} sources={sources} />
              </div>
            ) : (
              <p className="shimmer mt-2 text-sm">{uploading ? "Attaching…" : step ? `${mate.name}: ${step}` : `${mate.name} is thinking…`}</p>
            )}
            {pointNote && !working && <p className="mt-3 text-xs text-ink-soft">{pointNote}</p>}
            {extras > 0 && !working && <p className="mt-3 text-xs text-ink-soft">{mate.name} made something you can open in Mates.</p>}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2">
            <span className="ps-2 text-2xs text-ink-soft">{working ? "Esc to stop" : "Esc to clear"}</span>
            <div className="flex items-center gap-1">
              {answer && !working && (
                <Button size="sm" variant="ghost" icon={copied ? "check" : "copy"} onClick={() => void copy()}>
                  {copied ? "Copied" : "Copy"}
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={onOpenInMates}>
                Open in Mates
                <Kbd>{MOD} ↵</Kbd>
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
