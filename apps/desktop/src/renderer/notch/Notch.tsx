import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { MateAvatar } from "../chat/MateAvatar.tsx";
import { useCrew } from "../remote/crew.ts";
import { useLiveChats } from "../remote/liveRuns.ts";
import { SignedOutRow } from "../summon/BarSession.tsx";
import { SummonPanel } from "../summon/SummonPanel.tsx";
import { nextMode, OPEN_WIDTH, parseNotch, shapeSize, type NotchEvent, type NotchMode } from "./notch.logic.ts";

const notch = parseNotch(window.location.search);

/** A hover has to settle this long before the notch peeks, so passing the pointer over it doesn't. */
const PEEK_DELAY_MS = 90;

/**
 * Mates in the MacBook notch. At rest, the camera housing has an ear each side: your lead mate on
 * the left, a dot on the right when a mate is working on what you asked (blue) or has replied and
 * you haven't looked (amber). Signed out, it says so and opens to a way in. Hover and it
 * widens to say who. Click it, or press Alt+Space, and it grows down into the summon bar; Escape
 * or clicking elsewhere tucks it back in. The shape is one black element whose size animates; the
 * window never resizes, and only the shape takes the pointer.
 */
export function Notch({ signedIn }: { signedIn: boolean }) {
  const [mode, setMode] = useState<NotchMode>("rest");
  const [session, setSession] = useState(0);
  const [opened, setOpened] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const send = (event: NotchEvent) => setMode((current) => nextMode(current, event));
  const open = mode === "open";

  // Alt+Space on this screen, and clicking anywhere else (the window loses focus) to close.
  useEffect(() => window.mates.notch.onToggle(() => send("toggle")), []);
  useEffect(() => {
    const close = () => send("close");
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, []);

  // Open, it takes the keyboard so you can type; closed, it hands it straight back.
  useEffect(() => {
    if (open) {
      window.mates.notch.focus();
      setOpened((count) => count + 1);
    } else {
      window.mates.notch.blur();
    }
  }, [open]);

  // The panel is measured even while closed, so opening grows straight to the right height.
  useLayoutEffect(() => {
    const element = content.current!;
    const observer = new ResizeObserver(() => setContentHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const size = shapeSize(mode, notch, contentHeight);
  const style = { "--w": `${size.width}px`, "--h": `${size.height}px`, "--r": `${size.radius}px`, "--nh": `${notch.height}px`, "--nw": `${notch.width}px` } as CSSProperties;

  return (
    <div className="flex h-dvh justify-center">
      <div
        className="notch-shape"
        data-mode={mode}
        style={style}
        onPointerEnter={() => {
          window.mates.notch.setInteractive(true);
          peekTimer.current = setTimeout(() => send("hoverIn"), PEEK_DELAY_MS);
        }}
        onPointerLeave={() => {
          clearTimeout(peekTimer.current);
          window.mates.notch.setInteractive(false);
          send("hoverOut");
        }}
        onClick={open ? undefined : () => send("click")}
      >
        <div className="notch-ears" aria-hidden={open}>
          {signedIn ? (
            <Ears />
          ) : (
            <>
              <div className="flex min-w-0 flex-1 items-center ps-3">
                <span className="notch-ear-text truncate text-xs font-medium">Mates</span>
              </div>
              <div className="shrink-0" style={{ width: notch.width }} />
              <div className="flex min-w-0 flex-1 items-center justify-end pe-3">
                <span className="notch-ear-text truncate text-xs text-ink-soft">Sign in</span>
              </div>
            </>
          )}
        </div>

        <div className="notch-content" style={{ width: OPEN_WIDTH, paddingTop: notch.height }} inert={!open}>
          <div ref={content} className="pb-1.5">
            {signedIn ? (
              <SummonPanel
                key={session}
                focusSignal={opened}
                onReset={() => setSession(session + 1)}
                onHide={() => send("close")}
                onOpenInMates={(handoff) => {
                  window.mates.notch.openInMates(handoff);
                  setSession(session + 1);
                  send("close");
                }}
              />
            ) : (
              <SignedOutRow
                onOpenMates={() => {
                  window.mates.notch.openInMates({ mateId: null });
                  send("close");
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The ears at rest: your lead mate, and what's going on (an ask from here running, a reply you haven't seen). */
function Ears() {
  const live = useCrew();
  const running = useLiveChats();
  const crew = live.crew;
  const lead = crew?.mates.find((mate) => mate.id === crew.leadId) ?? crew?.mates[0];
  const mateOf = (chatId: string) => {
    const chat = crew?.chats.find((candidate) => candidate.id === chatId);
    return chat ? crew?.mates.find((mate) => mate.id === chat.leadId) : undefined;
  };
  const working = Object.keys(running).flatMap((chatId) => mateOf(chatId) ?? []);
  const replied = Object.entries(live.unread).flatMap(([chatId, unread]) => (unread ? (mateOf(chatId) ?? []) : []));
  const status = working.length ? `${working.map((mate) => mate.name).join(", ")} working` : replied.length ? `${replied[0]!.name} replied` : "All quiet";
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2 ps-2.5">
        {lead && <MateAvatar mate={{ ...lead, status: working.some((mate) => mate.id === lead.id) ? "working" : "idle" }} size={18} />}
        <span className="notch-ear-text truncate text-xs font-medium">{lead?.name ?? "Mates"}</span>
      </div>
      <div className="shrink-0" style={{ width: notch.width }} />
      <div className="flex min-w-0 flex-1 items-center justify-end gap-2 pe-3">
        <span className="notch-ear-text truncate text-xs text-ink-soft">{status}</span>
        {(working.length > 0 || replied.length > 0) && <span className={working.length ? "status-pulse size-2 shrink-0 rounded-full bg-brand" : "size-2 shrink-0 rounded-full bg-caution"} />}
      </div>
    </>
  );
}
