import { use } from "react";
import type { Card, CardStatus } from "../../data/sampleCrew.ts";
import type { CardAction } from "./cardAnswers.logic.ts";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { BriefCard } from "./BriefCard.tsx";
import { ChoiceCard } from "./ChoiceCard.tsx";
import { LiveMemoryLine, LiveScheduleCard, LiveWatchCard } from "./LiveCards.tsx";
import { SummaryCard } from "./SummaryCard.tsx";
import { CardMatesContext } from "./CardParts.tsx";
import { MemoryLine, SourcesPill } from "./QuietCards.tsx";
import { RunCard } from "./RunCard.tsx";
import { ConnectCard, ScheduleCard, WatchCard } from "./StandingCards.tsx";
import { ComparisonCard, PlanCard, ResultsCard } from "./WorkCards.tsx";
import { WorkActivity } from "../WorkActivity.tsx";
import { ConsultLine, HandoffCard, NewMateCard } from "./CrewCards.tsx";
import { DeckCard } from "./DeckCard.tsx";
import { AppPageCard } from "./AppPageCard.tsx";
import { ComputerCard } from "./ComputerCard.tsx";

type MessageCardProps = {
  card: Card;
  /** Who posted it, for "Kofi is carrying on" and "Kofi's take". */
  authorId: string;
  onAnswer: (state: "allowed" | "skipped") => void;
  /** A card that changes (a plan running, a routine paused) saves its new state here. */
  onChange: (card: Card) => void;
  /** Answers it: the reply's run carries on with the answer (remote/cardActions.ts). */
  onAction?: (action: CardAction) => void;
  /** The answer in flight, or why it couldn't go. */
  status?: CardStatus;
};

/** The card a message carries, whichever kind it is. */
export function MessageCard({ card, authorId, onAnswer, onChange, onAction, status }: MessageCardProps) {
  const mates = use(CardMatesContext);
  switch (card.type) {
    case "activity":
      return <WorkActivity card={card} />;
    case "computer":
      return <ComputerCard card={card} />;
    case "summary":
      return <SummaryCard card={card} />;
    case "handoff":
      return <HandoffCard card={card} />;
    case "newMate":
      return <NewMateCard card={card} />;
    case "consult":
      return <ConsultLine card={card} />;
    case "screenMarks":
      return <SummaryCard card={{ type: "summary", icon: "monitor", title: card.label, state: "done" }} />;
    case "deck":
      return <DeckCard card={card} />;
    case "appPage":
      return <AppPageCard card={card} />;
    case "choice":
      return <ChoiceCard card={card} onAction={onAction} status={status} />;
    case "brief":
      return <BriefCard card={card} />;
    case "approval":
      return <ApprovalCard card={card} onAnswer={onAnswer} onAction={onAction} status={status} />;
    case "run":
      return <RunCard card={card} />;
    case "sources":
      return <SourcesPill card={card} />;
    case "memory":
      return card.id ? <LiveMemoryLine card={card} /> : <MemoryLine card={card} onChange={onChange} canUndo={false} />;
    case "results":
      return <ResultsCard card={card} />;
    case "plan":
      return <PlanCard card={card} onChange={onChange} onAction={onAction} status={status} />;
    case "comparison":
      return <ComparisonCard card={card} />;
    case "schedule":
      return card.routineId ? <LiveScheduleCard card={card} /> : <ScheduleCard card={card} onChange={onChange} />;
    case "watch":
      return card.watchId ? <LiveWatchCard card={card} /> : <WatchCard card={card} onChange={onChange} />;
    case "connect":
      return <ConnectCard card={card} mateName={mates[authorId]?.name ?? "Your mate"} onAction={onAction} status={status} />;
  }
}
