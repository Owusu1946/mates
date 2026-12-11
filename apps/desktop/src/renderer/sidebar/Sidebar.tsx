import { Icon } from "../components/ui/Icon.tsx";
import type { CodePlace, RunRow } from "../code/runItems.ts";
import type { Chat, Mate } from "../data/sampleCrew.ts";
import { jumpNumber, sameSelection, type Selection } from "./Sidebar.logic.ts";
import { ChatRow } from "./ChatRow.tsx";
import { GroupFace } from "./GroupFace.tsx";
import { MateRow } from "./MateRow.tsx";
import { MateAvatar } from "../chat/MateAvatar.tsx";
import { PinnedShelf } from "./PinnedShelf.tsx";
import { isShelfFull, pinnedChats } from "./pins.logic.ts";
import { togglePinned, usePins } from "./pins.ts";
import { SidebarRow } from "./SidebarRow.tsx";
import { ProfileMenu } from "./ProfileMenu.tsx";
import { RepoRow } from "./RepoRow.tsx";
import { SidebarSection } from "./SidebarSection.tsx";

const RUNS_SHOWN = 5;

type SidebarProps = {
  you: string;
  chats: Chat[];
  mates: Record<string, Mate>;
  unread: Record<string, boolean>;
  places: CodePlace[];
  runs: RunRow[];
  showProjects: boolean;
  selection: Selection;
  jumpTargets: Selection[];
  showJumpHints: boolean;
  onSelect: (selection: Selection) => void;
  placeBadges: { activity: number; friends: number };
  onOpenSettings: () => void;
  onOpenUsage: () => void;
  onSignOut: () => void;
};

export function Sidebar({
  you,
  chats,
  mates,
  unread,
  places,
  runs,
  showProjects,
  selection,
  jumpTargets,
  showJumpHints,
  onSelect,
  placeBadges,
  onOpenSettings,
  onOpenUsage,
  onSignOut,
}: SidebarProps) {
  const { pins, hopped } = usePins();
  const pinned = pinnedChats(chats, pins);
  const full = isShelfFull(pins);
  const mateChats = chats.filter((chat) => chat.kind === "mate" && !pins.includes(chat.id));
  const groups = chats.filter((chat) => chat.kind === "group" && !pins.includes(chat.id));
  const earlier = chats.filter((chat) => chat.kind === "thread" && !pins.includes(chat.id));
  const groupMates = (chat: Chat) => chat.mateIds.flatMap((id) => (mates[id] ? [mates[id]] : []));
  const pinFor = (chat: Chat) => ({ full, onToggle: () => togglePinned(chat.id) });
  // Each place with its latest few runs, newest first; the rest are on its page.
  const repos = places.map((repo) => ({ repo, runs: runs.filter((run) => run.placeId === repo.id).slice(0, RUNS_SHOWN) }));
  const isSelected = (row: Selection) => sameSelection(selection, row);
  const jump = (row: Selection) => (showJumpHints ? jumpNumber(jumpTargets, row) : null);

  return (
    <nav data-focus-area="sidebar" aria-label="Crew" className="flex h-full w-(--sidebar-width) shrink-0 flex-col border-r border-line bg-rail pt-13">
      <div className="sidebar-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 py-2">
        <div className="flex flex-col gap-px">
          {(
            [
              { id: "activity", label: "What mates did", icon: "activity", badge: placeBadges.activity },
              { id: "routines", label: "Routines", icon: "clock", badge: 0 },
              { id: "friends", label: "Friends", icon: "users", badge: placeBadges.friends },
            ] as const
          ).map((place) => (
            <SidebarRow
              key={place.id}
              leading={<Icon name={place.icon} />}
              label={place.label}
              meta={place.badge > 0 ? <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-caution/20 px-1 text-[10px] font-semibold text-caution-ink">{place.badge}</span> : undefined}
              selected={isSelected({ kind: "place", id: place.id })}
              onClick={() => onSelect({ kind: "place", id: place.id })}
            />
          ))}
        </div>

        {pinned.length > 0 && (
          <SidebarSection label="Pinned">
            <PinnedShelf
              hopped={hopped}
              onSelect={(id) => onSelect({ kind: "chat", id })}
              items={pinned.map((chat) => {
                const lead = mates[chat.leadId];
                return {
                  id: chat.id,
                  title: chat.title,
                  face: chat.kind === "group" ? <GroupFace mates={groupMates(chat)} /> : lead && <MateAvatar mate={lead} size={38} />,
                  unread: Boolean(unread[chat.id]),
                  needsYou: chat.kind === "mate" && lead?.status === "waiting",
                  selected: isSelected({ kind: "chat", id: chat.id }),
                  jump: jump({ kind: "chat", id: chat.id }),
                };
              })}
            />
          </SidebarSection>
        )}

        {mateChats.length > 0 && (
          <SidebarSection label="Mates">
            {mateChats.map((chat) => (
              <MateRow
                key={chat.id}
                chat={chat}
                mate={mates[chat.leadId]!}
                selected={isSelected({ kind: "chat", id: chat.id })}
                unread={Boolean(unread[chat.id])}
                jump={jump({ kind: "chat", id: chat.id })}
                onSelect={() => onSelect({ kind: "chat", id: chat.id })}
                pin={pinFor(chat)}
              />
            ))}
          </SidebarSection>
        )}

        {groups.length > 0 && (
          <SidebarSection label="Groups">
            {groups.map((chat) => (
              <ChatRow
                key={chat.id}
                face={<GroupFace mates={groupMates(chat)} />}
                title={chat.title}
                subtitle={chat.preview}
                time={chat.time}
                unread={Boolean(unread[chat.id])}
                selected={isSelected({ kind: "chat", id: chat.id })}
                jump={jump({ kind: "chat", id: chat.id })}
                onSelect={() => onSelect({ kind: "chat", id: chat.id })}
                pin={pinFor(chat)}
              />
            ))}
          </SidebarSection>
        )}

        {earlier.length > 0 && (
          <SidebarSection label={`Earlier chats · ${earlier.length}`} defaultOpen={false}>
            {earlier.map((chat) => (
              <ChatRow
                key={chat.id}
                face={mates[chat.leadId] && <MateAvatar mate={mates[chat.leadId]!} size={34} />}
                title={chat.title}
                subtitle={chat.preview}
                time={chat.time}
                unread={Boolean(unread[chat.id])}
                selected={isSelected({ kind: "chat", id: chat.id })}
                jump={null}
                onSelect={() => onSelect({ kind: "chat", id: chat.id })}
                pin={pinFor(chat)}
              />
            ))}
          </SidebarSection>
        )}

        {showProjects && repos.length > 0 && (
          <SidebarSection label="Projects">
            {repos.map(({ repo, runs: repoRuns }) => (
              <RepoRow
                key={repo.id}
                repo={repo}
                runs={repoRuns}
                isSelected={(kind, id) => isSelected({ kind, id })}
                onSelectRepo={() => onSelect({ kind: "repo", id: repo.id })}
                onSelectRun={(id) => onSelect({ kind: "run", id })}
              />
            ))}
          </SidebarSection>
        )}

      </div>

      <div className="shrink-0 px-2 pt-1 pb-2">
        <ProfileMenu you={you} onOpenSettings={onOpenSettings} onOpenUsage={onOpenUsage} onSignOut={onSignOut} />
      </div>
    </nav>
  );
}
