import { useEffect } from "react";
import { MateAvatar } from "../chat/MateAvatar.tsx";
import type { CodePlace, RunRow } from "../code/runItems.ts";
import { Icon } from "../components/ui/Icon.tsx";
import type { Chat, Mate } from "../data/sampleCrew.ts";
import { jumpNumber, sameSelection, type Selection } from "./Sidebar.logic.ts";
import { pinnedChats } from "./pins.logic.ts";
import { removePinned, usePins } from "./pins.ts";
import { ProfileMenu } from "./ProfileMenu.tsx";
import { RepoRow } from "./RepoRow.tsx";
import { SidebarRow } from "./SidebarRow.tsx";
import { SidebarSection } from "./SidebarSection.tsx";

type SidebarProps = {
  you: string;
  chats: Chat[];
  mates: Record<string, Mate>;
  leadChatId: string;
  unread: Record<string, boolean>;
  places: CodePlace[];
  runs: RunRow[];
  showProjects: boolean;
  selection: Selection;
  jumpTargets: Selection[];
  showJumpHints: boolean;
  onSelect: (selection: Selection) => void;
  placeBadges: { activity: number; friends: number };
  onRecall: () => void;
  onMates: () => void;
  onCommands: () => void;
  onOpenSettings: () => void;
  onOpenUsage: () => void;
  onSignOut: () => void;
};

export function Sidebar({
  you,
  chats,
  mates,
  leadChatId,
  unread,
  places,
  runs,
  showProjects,
  selection,
  jumpTargets,
  showJumpHints,
  onSelect,
  placeBadges,
  onRecall,
  onMates,
  onCommands,
  onOpenSettings,
  onOpenUsage,
  onSignOut,
}: SidebarProps) {
  const { pins } = usePins();
  useEffect(() => { if (leadChatId) removePinned(leadChatId); }, [leadChatId]);
  const pinned = pinnedChats(chats, pins).filter((chat) => chat.id !== leadChatId);
  const home = chats.find((chat) => chat.id === leadChatId);
  const lead = home && mates[home.leadId];
  const isSelected = (row: Selection) => sameSelection(selection, row);
  const jump = (row: Selection) => (showJumpHints ? jumpNumber(jumpTargets, row) : null);
  const otherUnread = chats.some((chat) => chat.id !== leadChatId && unread[chat.id]);

  return (
    <nav
      data-focus-area="sidebar"
      aria-label="Your workspace"
      className="flex h-full w-(--sidebar-width) shrink-0 flex-col border-r border-line bg-rail pt-13"
    >
      <div className="sidebar-scroll flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-2 py-3">
        {home && lead && (
          <button
            type="button"
            aria-current={isSelected({ kind: "chat", id: home.id }) ? "page" : undefined}
            onClick={() => onSelect({ kind: "chat", id: home.id })}
            className="flex w-full items-center gap-3 rounded-3xl px-3 py-4 text-left outline-none transition-colors hover:bg-rail-hover focus-visible:ring-2 focus-visible:ring-brand aria-[current=page]:bg-rail-selected"
          >
            <MateAvatar mate={lead} size={42} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{lead.name}</span>
              <span className="mt-1 block truncate text-xs text-ink-soft">
                {lead.status === "waiting"
                  ? "Needs you"
                  : lead.status === "thinking" || lead.status === "working"
                    ? (lead.step ?? "Working on it")
                    : "Your mate"}
              </span>
            </span>
            {unread[home.id] && <span className="size-2 shrink-0 rounded-full bg-brand" aria-label="Unread" />}
          </button>
        )}
        <div className="flex flex-col gap-1">
          <SidebarRow
            leading={<Icon name="activity" />}
            label="Handling"
            meta={placeBadges.activity ? `${placeBadges.activity} need you` : undefined}
            selected={selection.kind === "place" && ["handling", "activity", "routines"].includes(selection.id)}
            onClick={() => onSelect({ kind: "place", id: "handling" })}
          />
          <SidebarRow
            leading={<Icon name="brain" />}
            label="Context"
            selected={isSelected({ kind: "place", id: "context" })}
            onClick={() => onSelect({ kind: "place", id: "context" })}
          />
          <SidebarRow leading={<Icon name="search" />} label="Recall" onClick={onRecall} />
        </div>
        {pinned.length > 0 && (
          <SidebarSection label="Pinned" defaultOpen={false}>
            {pinned.map((chat) => (
              <SidebarRow
                key={chat.id}
                leading={<Icon name={chat.kind === "group" ? "users" : "message"} />}
                label={chat.title}
                selected={isSelected({ kind: "chat", id: chat.id })}
                unread={Boolean(unread[chat.id])}
                jump={jump({ kind: "chat", id: chat.id })}
                onClick={() => onSelect({ kind: "chat", id: chat.id })}
              />
            ))}
          </SidebarSection>
        )}
        {showProjects && places.length > 0 && (
          <SidebarSection label="Projects" defaultOpen={selection.kind === "repo" || selection.kind === "run"}>
            {places.map((repo) => (
              <RepoRow
                key={repo.id}
                repo={repo}
                runs={runs.filter((run) => run.placeId === repo.id).slice(0, 5)}
                isSelected={(kind, id) => isSelected({ kind, id })}
                onSelectRepo={() => onSelect({ kind: "repo", id: repo.id })}
                onSelectRun={(id) => onSelect({ kind: "run", id })}
              />
            ))}
          </SidebarSection>
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-1 px-2 pt-2 pb-2">
        <SidebarRow data-mate-directory-trigger leading={<Icon name="users" />} label="Other mates" unread={otherUnread} onClick={onMates} />
        <SidebarRow
          leading={<Icon name="users" />}
          label="Friends"
          meta={placeBadges.friends || undefined}
          selected={isSelected({ kind: "place", id: "friends" })}
          onClick={() => onSelect({ kind: "place", id: "friends" })}
        />
        <SidebarRow leading={<Icon name="search" />} label="Commands" onClick={onCommands} />
        <div className="mt-2 border-t border-line pt-2">
          <ProfileMenu you={you} onOpenSettings={onOpenSettings} onOpenUsage={onOpenUsage} onSignOut={onSignOut} />
        </div>
      </div>
    </nav>
  );
}
