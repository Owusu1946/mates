import type { ComposerEditorHandle } from "./ComposerEditor.tsx";
import type { Dispatch, ReactNode, Ref } from "react";
import { RightPanel } from "../code/RightPanel.tsx";
import { PanelBoundary } from "../components/PanelBoundary.tsx";
import type { Chat, Mate, Message } from "../data/sampleCrew.ts";
import type { ChatAction, ChatFlow } from "./chatFlow.logic.ts";
import { ChatComposer } from "./ChatComposer.tsx";
import { ChatHeader, type SidePanel } from "./ChatHeader.tsx";
import type { MessageAction } from "./MessageActions.tsx";
import { pinnedOf, quoteOf } from "./messageActions.logic.ts";
import { MessagesTimeline } from "./MessagesTimeline.tsx";
import { mentionChoices, type MentionPicks } from "./mentions.logic.ts";
import { PinnedBar } from "./PinnedBar.tsx";
import { stableRows } from "./stableRows.ts";
import { ComposeContext } from "./cards/CardParts.tsx";
import { AppQuoteContext, AppSendContext } from "./appPages.ts";
import { useAuth } from "../auth/account.ts";
import { cardKey, useCardActions } from "../remote/cardActions.ts";
import { useFeedback } from "../remote/feedback.ts";
import { shownStatus } from "./cards/cardAnswers.logic.ts";
import { toggleMessagePin, useMessagePins } from "../remote/messagePins.ts";
import { useRunWatch, useWatching } from "../remote/runWatch.ts";
import { useChatActions } from "../remote/send.ts";
import { useThread } from "../remote/thread.ts";
import { usableApps } from "../settings/apps.logic.ts";
import { useAppList } from "../remote/apps.ts";
import { uploadAttachment } from "../remote/attachments.ts";

type ChatViewProps = {
  chat: Chat;
  /** Mates as they are right now (a reply in progress shows in the header). */
  mates: Record<string, Mate>;
  /** Mates for the timeline, which don't change while a reply streams. */
  timelineMates: Record<string, Mate>;
  flow: ChatFlow;
  dispatch: Dispatch<ChatAction>;
  composerRef: Ref<ComposerEditorHandle>;
  quiet: boolean;
  /** The Call or Computer panel beside the chat, drawn by the layout. */
  side: SidePanel;
  sidePanel: ReactNode;
  inCall: boolean;
  computerBusy: boolean;
  onSide: (side: SidePanel) => void;
  onEdit: () => void;
};

/**
 * One chat: header, timeline and composer, with the Call or Computer panel beside it. Keyed by
 * chat, so switching starts fresh and fades in.
 */
export function ChatView({ chat, mates, timelineMates, flow, dispatch, composerRef, quiet, side, sidePanel, inCall, computerBusy, onSide, onEdit }: ChatViewProps) {
  const lead = mates[chat.leadId]!;
  // The chat's real history, with what you send and what streams back (remote/thread.ts, send.ts).
  const thread = useThread(chat.id, chat.leadId);
  const actions = useChatActions(chat.id);
  useRunWatch(chat.id);
  useWatching(chat.id);
  const feedback = useFeedback();
  const { userId, getToken } = useAuth();
  const pins = useMessagePins(userId, chat.id);
  const togglePin = (message: Message) => userId && toggleMessagePin(userId, chat.id, message.sourceId ?? message.id);
  // What only this device knows about a row: a send that didn't go, your thumbs on a reply, your pins.
  const cardActions = useCardActions(chat.id);
  const fromApi = thread.rows.map((message) => {
    const rating = message.author !== "me" ? feedback.ratings[message.sourceId ?? message.id] : undefined;
    const failed = actions.failed.get(message.id);
    const pinned = pins.includes(message.sourceId ?? message.id);
    // Answers to its cards in flight here, while each card still waits (cardAnswers.logic.ts).
    const statuses = message.cards ? Object.fromEntries(message.cards.flatMap((card, index) => {
      const status = shownStatus(card, cardActions.statuses[cardKey(message.id, index)]);
      return status ? [[index, status]] : [];
    })) : {};
    const answering = Object.keys(statuses).length > 0;
    return failed || rating || pinned || answering ? { ...message, ...(failed ? { failed: true, failedReason: failed } : {}), ...(rating ? { rating } : {}), ...(pinned ? { pinned } : {}), ...(answering ? { cardStatuses: statuses } : {}) } : message;
  });
  // Notes only this window made (a call's summary, a hand-off from the summon bar) follow the real messages.
  // Rows that didn't change stay the same objects, so a streamed word draws only its own row.
  const messages = stableRows(chat.id, [...fromApi, ...(flow.messages[chat.id] ?? [])]);
  // One reply at a time per chat, as the API allows.
  const busy = messages.some((message) => message.live);
  const replying = flow.replying[chat.id];
  const nameOf = (author: string) => (author === "me" ? "You" : (mates[author]?.name ?? ""));
  // The @ menu offers the apps you've connected.
  const apps = useAppList("", true).apps;
  const connected = usableApps(apps);
  // The draft goes to the API; the composer clears at once, and a send that fails stays in the chat to try again.
  const sendDraft = async (text = flow.drafts[chat.id] ?? "", files: File[] = []) => {
    if ((!text.trim() && !files.length) || busy) return;
    const attachments = await Promise.all(files.map(async (file) => {
      const uploaded = await uploadAttachment(() => getToken(), file, file.name || "image.png");
      return { id: uploaded.id };
    }));
    void actions.send(text.trim(), { attachments });
    dispatch({ type: "draft", chatId: chat.id, text: "" });
    dispatch({ type: "reply", chatId: chat.id, quote: null });
  };
  // The stored message a row shows, and the one it answers.
  const sourceOf = (message: Message) => message.sourceId ?? message.id;
  const parentOf = (message: Message) => thread.thread?.items.find((item) => item.message.id === sourceOf(message))?.parentId ?? null;
  const mentions = {
    mateOf: (id: string) => mates[id],
    appOf: (slug: string) => apps.find((app) => app.slug === slug),
    hint: chat.kind === "mate" ? "Mentioning a mate shares this chat with them." : undefined,
    choicesFor: (query: string, picks: MentionPicks) =>
      mentionChoices({
        query,
        kind: chat.kind,
        primaryMateId: chat.leadId,
        members: chat.mateIds.map((id) => mates[id]!).filter(Boolean),
        ownedMates: Object.values(mates),
        connectedApps: connected,
        picks,
      }),
  };
  const focusComposer = () => requestAnimationFrame(() => composerRef && "current" in composerRef && composerRef.current?.focus());

  const onAction = (message: Message, action: MessageAction) => {
    if (action.type === "reply") {
      dispatch({ type: "reply", chatId: chat.id, quote: quoteOf(message) });
      focusComposer();
    } else if (action.type === "pin") togglePin(message);
    else if (action.type === "rate") void feedback.rate(message.sourceId ?? message.id, action.rating, action.reason);
    else if (action.type === "version") {
      const version = message.versionIds?.[action.index];
      if (version) thread.showVersion(version);
    } else if (action.type === "regenerate") {
      const question = parentOf(message);
      if (question) void actions.regenerate(question);
    } else if (action.type === "retry") void actions.retry(message.id);
  };
  const editMessage = (message: Message, text: string) => void actions.edit(sourceOf(message), text.trim());
  return (
    <div data-run-row className="flex h-full min-w-0 animate-fade">
      <div className="chat-column relative flex min-w-0 flex-1 flex-col" data-has-pins={pinnedOf(messages).length > 0}>
        <div className="chat-header-overlay pointer-events-none absolute inset-x-0 top-0 z-20">
          <div aria-hidden="true" className="chat-header-blur pointer-events-none absolute inset-x-0 top-0 -bottom-4">
            {[2, 4, 8, 16].map((blur, index) => (
              <span key={blur} className="absolute inset-0" style={{ backdropFilter: `blur(${blur}px)`, maskImage: `linear-gradient(to bottom, black, transparent ${100 - index * 20}%)` }} />
            ))}
          </div>
        <ChatHeader
          chat={chat}
          lead={lead}
          mates={chat.mateIds.map((id) => mates[id]!)}
          side={side}
          inCall={inCall}
          computerBusy={computerBusy}
          onCall={() => onSide(side === "call" ? null : "call")}
          onComputer={() => onSide(side === "computer" ? null : "computer")}
          onEdit={onEdit}
        />
        <PinnedBar pinned={pinnedOf(messages)} nameOf={nameOf} onUnpin={togglePin} />
        </div>
        <ComposeContext value={(text) => {
          dispatch({ type: "draft", chatId: chat.id, text });
          focusComposer();
        }}>
        <AppSendContext value={(text) => void sendDraft(text)}>
        <AppQuoteContext value={({ page, text }) => {
          // A quote from a live page goes above what you were writing, saying which page it's from.
          const draft = flow.drafts[chat.id] ?? "";
          const quote = `From ${page}:\n> ${text.replace(/\s+/g, " ")}\n\n`;
          dispatch({ type: "draft", chatId: chat.id, text: `${quote}${draft}` });
          focusComposer();
        }}>
        <MessagesTimeline
          chatId={chat.id}
          messages={messages}
          quiet={quiet}
          mates={timelineMates}
          group={chat.kind === "group"}
          onAnswer={(messageId, state) => dispatch({ type: "answer", chatId: chat.id, messageId, state })}
          onCard={(messageId, card) => dispatch({ type: "card", chatId: chat.id, messageId, card })}
          onCardAction={(message, index, action) => {
            const card = message.cards?.[index];
            const resumeRunId = card && "resumeRunId" in card ? card.resumeRunId : undefined;
            // A connection's run may need several apps: it carries on once they're all connected.
            const apps = message.cards?.flatMap((other) => (other.type === "connect" && other.resumeRunId === resumeRunId ? [other.app.slug] : []));
            void cardActions.answer({ rowId: message.id, replyId: message.sourceId ?? message.id, index, resumeRunId, ...(card?.type === "connect" ? { app: card.app.slug, apps } : {}) }, action);
          }}
          onAction={onAction}
          onEdit={editMessage}
          history={{ loading: thread.loading, error: thread.error, hasMore: thread.hasMore, loadingEarlier: thread.loadingEarlier, onLoadEarlier: thread.loadEarlier, onRetry: thread.refresh }}
          composer={(
            <ChatComposer
              ref={composerRef}
              draft={flow.drafts[chat.id] ?? ""}
              placeholder={chat.kind === "group" ? `Message ${chat.title}` : `Message ${lead.name}`}
              busy={busy}
              onDraft={(text) => dispatch({ type: "draft", chatId: chat.id, text })}
              attachments
              onSend={(files) => sendDraft(undefined, files)}
              mentions={mentions}
              replyingTo={replying && { quote: replying, mate: mates[replying.author], onCancel: () => dispatch({ type: "reply", chatId: chat.id, quote: null }) }}
              onStop={() => void actions.stop()}
              voice={{ onSend: (text, files) => sendDraft(text, files) }}
            />
          )}
        />
        </AppQuoteContext>
        </AppSendContext>
        </ComposeContext>
      </div>
      <RightPanel open={side !== null} tabs={side === "call" ? [{ id: "call", label: "Call", icon: "phone" }] : side === "page" ? [{ id: "page", label: "Page", icon: "globe" }] : side === "app" ? [{ id: "app", label: "Page", icon: "grid" }] : [{ id: "computer", label: "Computer", icon: "monitor" }]} active={side ?? "computer"} onClose={() => onSide(null)}>
        <PanelBoundary key={side ?? "none"}>{sidePanel}</PanelBoundary>
      </RightPanel>
    </div>
  );
}
