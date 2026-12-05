import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import HeadphonesIcon from "@hugeicons/core-free-icons/HeadphonesIcon";
import Tick01Icon from "@hugeicons/core-free-icons/Tick01Icon";
import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Mic01Icon from "@hugeicons/core-free-icons/Mic01Icon";
import Home01Icon from "@hugeicons/core-free-icons/Home01Icon";
import MessageMultiple01Icon from "@hugeicons/core-free-icons/MessageMultiple01Icon";
import Notification03Icon from "@hugeicons/core-free-icons/Notification03Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import { SVG } from "@mhaadi/svg/react";
import { iconSource } from "@muse-clone/client-core/svg";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode,
} from "react";
import type { PolygonState } from "@muse-clone/mascot";
import { mate, type Gradient } from "../palette";
import type { ShapeName } from "../shapes";
import Mascot from "./Mascot";
import "./SlackDemo.css";

/**
 * Mates in a Slack channel, laid out like Slack's phone app so it reads at a glance: you mention
 * @Mates and name a mate, it checks in, asks before sending, then hands the next part to another
 * mate. True to how Slack works: there is one app to mention, and each mate posts through it under
 * its own name with its mascot as the picture (chat:write.customize); mates aren't Slack users, so
 * a handoff names the mate in bold rather than as a mention. Approve and Change both work; a
 * visitor who just watches sees it approved after a moment.
 */

type BotMate = { name: string; gradient: Gradient; shape?: ShapeName };
type Slot = { day: string; time: string };

const NOVA: BotMate = { name: "Nova", gradient: mate("blue"), shape: "triangle" };
const IVY: BotMate = { name: "Ivy", gradient: mate("green"), shape: "circle" };
const SLOTS: Slot[] = [
  { day: "Tuesday", time: "10:00" },
  { day: "Wednesday", time: "14:00" },
];
const CHANNEL = "launch-plan";
// Slack's aubergine and mention blue, taken from the mates' own colours.
const TINTS = { "--sd-home": mate("purple")[2], "--sd-mention": mate("blue")[0], "--sd-mention-ink": mate("blue")[2],
} as CSSProperties;

// The thread plays forward one step at a time; the approval card waits at "asking".
const STEPS = ["empty", "you", "checking", "asking", "approved", "sent", "drafting", "done",
] as const;
type Step = (typeof STEPS)[number];
const AFTER: Partial<Record<Step, number>> = { empty: 700, you: 900, checking: 1900, approved: 800, sent: 1000, drafting: 2200,
};
const AUTO_APPROVE_MS = 4200;

export default function SlackDemo() {
  const root = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>("empty");
  const [slot, setSlot] = useState(0);
  const [visible, setVisible] = useState(false);
  const touched = useRef(false);
  const at = (s: Step) => STEPS.indexOf(step) >= STEPS.indexOf(s);

  // Only play while someone can see it; reduced motion shows the finished thread.
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setStep("done");
      return;
    }
    const node = root.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting), { threshold: 0.35,
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const wait = AFTER[step] ?? (step === "asking" && !touched.current ? AUTO_APPROVE_MS : undefined);
    if (wait === undefined) return;
    const id = setTimeout(() => setStep(STEPS[STEPS.indexOf(step) + 1]!), wait);
    return () => clearTimeout(id);
  }, [visible, step]);

  // New messages land at the bottom, like the app.
  useEffect(() => {
    const node = thread.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [step, slot]);

  const approve = () => {
    touched.current = true;
    setStep("approved");
  };
  const change = () => {
    touched.current = true;
    setSlot((s) => (s + 1) % SLOTS.length);
  };
  const replay = useCallback(() => {
    touched.current = false;
    setSlot(0);
    setStep("empty");
  }, []);

  const { day, time } = SLOTS[slot]!;

  return (
    <div className="slack-demo" ref={root} style={TINTS}>
      <header className="sd-bar">
        <span className="sd-round" aria-hidden="true">
          <SVG src={iconSource(ArrowLeft01Icon)} width="10" height="16" />
        </span>
        <div className="sd-channel">
          <b>
            <span className="sd-hash">#</span> {CHANNEL}
          </b>
          <span>3 members · 2 tabs</span>
        </div>
        <span className="sd-round" aria-hidden="true">
          <SVG src={iconSource(HeadphonesIcon)} width="20" height="20" />
        </span>
      </header>

      <div className="sd-thread" ref={thread} aria-live="polite">
        <div className="sd-day">Today</div>

        {at("you") && (
          <Message author="Kenneth" avatar={<span className="sd-you">K</span>} time="9:41">
            <span className="sd-mention">@Mates</span> Nova, find a time with Ivy next week and send
            the invite
          </Message>
        )}

        {at("checking") && (
          <Message author={NOVA.name} avatar={<Face mate={NOVA} state={at("asking") ? "happy" : "thinking"} />} time="9:41" app>
            {at("asking") ? (
              <>
                <p>
                  {day} {time} works for you and Ivy.
                </p>
                <div className={`sd-card${at("approved") ? " done" : ""}`}>
                  <b>Send invite</b>
                  <span>
                    Launch sync · {day.slice(0, 3)} {time} · 30 min · 3 guests
                  </span>
                  {at("approved") ? (
                    <span className="sd-approved">
                      <SVG src={iconSource(Tick01Icon)} width="14" height="14" aria-hidden="true" />
                      Approved by you
                    </span>
                  ) : (
                    <>
                      <div className="sd-actions">
                        <button type="button" className="sd-approve" onClick={approve}>
                          Approve
                        </button>
                        <button type="button" onClick={change}>
                          Change
                        </button>
                      </div>
                      <small>Only you can approve</small>
                    </>
                  )}
                </div>
              </>
            ) : (
              <p className="sd-status">
                <span className="sd-spinner" aria-hidden="true" />
                Checking both calendars…
              </p>
            )}
            {at("sent") && (
              <p>
                Invite sent. <b>Ivy</b>, can you draft the agenda?
              </p>
            )}
          </Message>
        )}

        {at("drafting") && (
          <Message author={IVY.name} avatar={<Face mate={IVY} state={at("done") ? "happy" : "working"} />} time="9:42" app>
            {at("done") ? (
              <>
                <p>Agenda’s in the invite:</p>
                <ol>
                  <li>Where the launch stands</li>
                  <li>What’s blocking the beta</li>
                  <li>Who owns each next step</li>
                </ol>
              </>
            ) : (
              <p className="sd-status">
                <span className="sd-spinner" aria-hidden="true" />
                Drafting the agenda…
              </p>
            )}
          </Message>
        )}

        {step === "done" && (
          <button type="button" className="sd-replay" onClick={replay}>
            Replay
          </button>
        )}
      </div>

      <div className="sd-composer" aria-hidden="true">
        <span className="sd-plus">
          <SVG src={iconSource(Add01Icon)} width="14" height="14" />
        </span>
        <span className="sd-field">Message #{CHANNEL}</span>
        <SVG src={iconSource(Mic01Icon)} width="18" height="18" />
      </div>

      <nav className="sd-tabs" aria-hidden="true">
        <div className="sd-tabset">
          <span className="sd-tab on">
            <SVG src={iconSource(Home01Icon)} width="20" height="20" />
            Home
          </span>
          <span className="sd-tab">
            <SVG src={iconSource(MessageMultiple01Icon)} width="20" height="20" />
            DMs
          </span>
          <span className="sd-tab">
            <SVG src={iconSource(Notification03Icon)} width="20" height="20" />
            Activity
          </span>
          <span className="sd-tab">
            <SVG src={iconSource(MoreHorizontalIcon)} width="20" height="20" />
            More
          </span>
        </div>
        <span className="sd-search">
          <SVG src={iconSource(Search01Icon)} width="22" height="22" />
        </span>
      </nav>
    </div>
  );
}

function Message({ author, avatar, time, app, children,
}: { author: string; avatar: ReactNode; time: string; app?: boolean; children: ReactNode;
}) {
  return (
    <div className="sd-msg">
      <div className="sd-avatar">{avatar}</div>
      <div className="sd-body">
        <div className="sd-head">
          <b>{author}</b>
          {app && <span className="sd-app">APP</span>}
          <time>{time}</time>
        </div>
        <div className="sd-text">{children}</div>
      </div>
    </div>
  );
}

function Face({ mate: m, state }: { mate: BotMate; state: PolygonState }) {
  return <Mascot size={38} gradient={m.gradient} shape={m.shape} state={state} />;
}
