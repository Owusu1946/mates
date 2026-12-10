import type { ReactNode } from "react";
import { MessageRow } from "../chat/MessageRow.tsx";
import { TimelineViewport } from "../chat/TimelineViewport.tsx";
import type { Mate } from "../data/sampleCrew.ts";
import { ChangedFilesCard } from "./ChangedFilesCard.tsx";
import type { LiveRun } from "@muse-clone/code-core/timeline";
import type { RunItem } from "./runItems.ts";
import { ToolApprovalRow } from "./ToolApprovalRow.tsx";
import { LiveWorkGroup, WorkGroup } from "./WorkGroup.tsx";

type RunTimelineProps = {
  runId: string;
  state: Pick<LiveRun, "items" | "live">;
  mate: Mate;
  composer: ReactNode;
  onAnswer: (approvalId: string, allow: boolean) => void;
  onOpenFile?: (path: string) => void;
  /** The run is going: between steps (and before the first) the timeline says so, never goes quiet. */
  working?: boolean;
};

const settled = "[content-visibility:auto] [contain-intrinsic-size:auto_3rem]";

export function RunTimeline({ runId, state, mate, composer, onAnswer, onOpenFile, working = false }: RunTimelineProps) {
  const { items, live } = state;
  const lastItem = items.at(-1);
  const content = `${items.length}:${live?.steps.length ?? -1}:${live?.current?.id ?? ""}`;

  const renderItem = (item: RunItem) => {
    switch (item.type) {
      case "message":
        return (
          <div className={item.pending ? "opacity-60" : undefined} title={item.pending ? "The coder takes this at its next safe point." : undefined}>
            <MessageRow message={{ id: item.id, author: item.author === "me" ? "me" : mate.id, text: item.text }} mate={mate} showAuthor={false} onAnswer={() => {}} />
          </div>
        );
      case "work":
        return (
          <div className={settled}>
            <WorkGroup steps={item.steps} durationMs={item.durationMs} />
          </div>
        );
      case "approval":
        return <ToolApprovalRow approval={item} mateName={mate.name} onAnswer={(allow) => onAnswer(item.id, allow)} />;
      case "changes":
        return (
          <div className={settled}>
            <ChangedFilesCard patches={item.patches} onOpenFile={onOpenFile} />
          </div>
        );
    }
  };

  return (
    <TimelineViewport scrollKey={runId} contentKey={content} followLatest={lastItem?.type === "message" && lastItem.author === "me"} composer={composer}>
      <div className="mx-auto flex w-full max-w-(--chat-max-width) flex-col gap-4 px-6 pt-6 pb-5">
        {items.map((item) => (
          <div key={item.id}>{renderItem(item)}</div>
        ))}
        {live && <LiveWorkGroup key={live.id} group={live} />}
        {working && !live && lastItem?.type !== "approval" && (
          <div className="flex min-h-6 animate-fade items-center px-0.5 text-sm" role="status">
            <span className="live-shine">{items.some((item) => item.type === "work") ? "Working…" : "Getting ready…"}</span>
          </div>
        )}
      </div>
    </TimelineViewport>
  );
}
