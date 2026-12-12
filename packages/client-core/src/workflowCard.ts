import type { ActivityStep, RunStatus } from "./activity.ts";

export type LookupScope = {
  id: string;
  /** Internal grouping key; opaque provider/account IDs are never displayed. */
  requestKey?: string;
  toolkit: string;
  checkedAt: string;
  account?: string;
  container?: string;
  query?: string;
  filters?: string[];
  area?: string;
  start?: string;
  end?: string;
  timezone?: string;
  limit?: number;
  coverage: "limited" | "unverified";
  outcome: "returned" | "empty" | "unavailable" | "unconfirmed";
};

export type ScreenBox = { image: "Front window.jpg" | "Whole screen.jpg" | "Selected area.jpg"; x: number; y: number; width: number; height: number };
export type ScreenMark = { label: string; element?: string; box?: ScreenBox };
export type ScreenPoint = { marks: ScreenMark[]; steps: { text: string; marks: ScreenMark[] }[] };

export type RideHandoff = { url: string; fallbackUrl?: string; prefilled: boolean };
export type RideSummary = {
  provider: string;
  mode: "best" | "rides" | "transit";
  service: "passenger" | "delivery";
  status?: string;
  rides?: { provider: string; name: string; price: { amount: number; currency: string } | null; etaMinutes?: number; availability?: string }[];
  ridesStatus?: string;
  ridesComplete?: boolean;
  ridesTruncated?: boolean;
  transit?: { fare: number; currency: string; minutes?: { min?: number; max?: number }; steps: { instruction?: string; route?: string; type?: string; fare?: number; stopCount?: number }[] }[];
  transitStatus?: string;
  transitComplete?: boolean;
  transitNetwork?: string;
  note: string;
  from: string;
  to: string;
  country: "gh" | "gb";
  fetchedAt: string;
};

export type WorkflowCard = {
  kind: "step" | "connection" | "choice" | "results" | "browser" | "schedule" | "approval" | "memory" | "plan" | "speaker" | "team" | "handoff" | "comparison" | "note" | "code" | "sources" | "call" | "deck" | "watch" | "prep" | "consult" | "memories" | "mate" | "github" | "rides" | "ride_location" | "computer" | "friend_request" | "page" | "screen_marks";
  phase: "running" | "done" | "error" | "waiting";
  label: string;
  detail?: string;
  lookupScopes?: LookupScope[];

  recovery?: { id: string; retryable: boolean; attempt: number; retryAt?: string; partial: boolean; uncertainWrite: boolean; connectionRequired?: boolean };
  rides?: RideSummary & { handoffs?: (RideHandoff | null)[] };
  rideLocation?: { destination: string; country: "gh" | "gb"; mode: "best" | "rides" | "transit"; service?: "passenger" | "delivery" };
  routineId?: string;
  routineVersion?: number;
  routineSpec?: Record<string, unknown>;
  nextRunAt?: string;
  approvalFields?: { label: string; value: string }[];
  approval?: {
    mate: string;
    category: "send" | "share" | "delete" | "spend";
    targets: string[];
    canAlways: boolean;
    unattended: boolean;
    choice?: "allow" | "always" | "decline";
    reason?: string;
    more?: string[];
  };
  activity?: ActivityStep[];
  activityStatus?: RunStatus;
  startedAt?: string;
  finishedAt?: string;
  memory?: { id: string; text: string; action: "saved" | "updated" | "forgotten" };
  speaker?: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] };
  handoff?: {
    round?: number;
    asked?: boolean;
    from: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] };
    items: { mate: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] }; task: string; status: "queued" | "working" | "review" | "changes" | "done" | "waiting" | "failed"; step?: string; id?: string }[];
  };
  comparison?: {
    lead: { id: string; name: string };
    perMate: { mate: { id: string; name: string; role: string }; recommendation: string; basis: string }[];
    disagreements: string[];
    suggestion: string;
    failedMates: { id: string; name: string }[];
  };
  code?: {
    runId: string;
    repo: string;
    /** The project it ran in; none for a GitHub repo's run. */
    projectId?: string;
    /** Where it works: your computer, or the mates' cloud. */
    place?: "computer" | "cloud";
    branch: string;
    status: "queued" | "cloning" | "coding" | "checking" | "pushing" | "done" | "failed" | "cancelled";
    checks: { name: string; command: string; passed: boolean; output: string }[];
    activity?: { at: string; text: string }[];
    costUsd?: number;
    pr?: { number: number; url: string; title: string; additions?: number; deletions?: number; files?: number; draft?: boolean };
    notes?: { kind: "already_failing" | "still_failing" | "warning" | "install_failed" | "out_of_time"; text: string }[];
    error?: string;
  };
  computer?: {
    goalId: string;
    goal: string;
    place?: "pc";
    status: "queued" | "running" | "waiting" | "done" | "failed" | "cancelled";
    waitingFor?: "login" | "approval" | "question" | "user_control";
    question?: string;
    steps: { at: string; label: string }[];
    summary?: string;
    evidence?: { label: string; url?: string }[];
    files?: { name: string; size: number; id?: string; contentType?: string; skipped?: "too_big" | "type" | "limit" }[];
    error?: string;
  };
  page?: {
    pageId: string;
    title: string;
    emoji: string | null;
    status: "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";
    built: number;
    total: number;
    version: number;
    sections: string[];
    format?: "app";
    height?: number;
    draftId?: string;
    shared: boolean;
    url?: string;
    summary?: string;
    updatedAt: string;
    error?: string;
  };
  friendRequest?: {
    id: string;
    kind: "tell" | "ask" | "find_time";
    role: "sent" | "received";
    friendUserId: string;
    friendName: string;
    text: string;
    status: "held" | "delivered" | "waiting" | "answered" | "declined" | "expired" | "cancelled";
    policy: "allowed" | "asked";
    draft?: string;
    answer?: { text: string; by: "mate" | "person" };
    meeting?: { title: string; kind: string; durationMin: number; place: string | null };
    slots?: { start: string; end: string; reason: string }[];
    booked?: { start: string; end: string; link: string | null; ics: string | null };
    guest?: { url: string; message: string };
  };
  github?: { mate: string };
  sources?: { id: string; url: string; title: string; domain: string; publishedAt: string | null; favicon: string }[];
  deck?: {
    deckId: string;
    title: string;
    status: "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";
    built: number;
    total: number;
    version: number;
    slides: { id: string; layout: string; title: string }[];
    error?: string;
  };
  watch?: {
    watchId: string;
    version: number;
    title: string;
    kind: "web" | "app";
    condition: string;
    action: string;
    status: "active" | "paused" | "fired" | "expired" | "cancelled" | "failed";
    every: string | null;
    app: string | null;
    lastNote: string | null;
    lastCheckedAt: string | null;
    expiresAt: string;
    firedAt: string | null;
  };
  memories?: { count: number };
  screen?: ScreenPoint;
  consult?: { mate: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] }; question: string; found: number };
  prep?: {
    prepId: string;
    title: string;
    startsAt: string;
    attendees: { name: string | null; email: string; lastContact: string | null }[];
    brief: string;
    openItems: string[];
    usual: string | null;
    meetingUrl: string | null;
    mateId: string;
    mateName: string;
  };
  call?: { callId: string; durationSec: number; summary: string; actionItems: string[]; mates: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] }[]; lines: number };
  note?: { title: string; version: number; author: string; chatId: string };
  mate?: { id: string; name: string; role: string; roleDescription: string; color: string; shape?: string | null; gradient: [string, string, string]; chatId: string };
  team?: { chatId: string; name: string; mission?: boolean; members: { id: string; name: string; role: string; color: string; shape?: string; gradient: [string, string, string] }[] };
  plan?: {
    summary: string;
    actions: {
      id: string;
      title: string;
      kind: "app" | "reminder";
      app?: string;
      logo?: string;
      details: { label: string; value: string }[];
      status: "proposed" | "running" | "done" | "failed" | "skipped";
      verification?: "confirmed" | "failed" | "unconfirmed";
      completedAt?: string;
      error?: string;
      links?: { label: string; url: string }[];
      undo?: { kind: "app" | "reminder"; id: string; expiresAt?: string };
    }[];
  };
  toolkit?: string;
  name?: string;
  logo?: string;
  resumeRunId?: string;
  browserSessionId?: string;
  browserStatus?: string;
  browserUrl?: string;
  browserSteps?: { label: string; state: "running" | "done" | "waiting" | "error" }[];
  stage?: "discovery" | "preparation" | "execution" | "summary";
  options?: {
    id: string;
    label: string;
    detail?: string;
    toolkit: string;
    logo?: string;
    accountId?: string;
  }[];
  items?: {
    sourceId: string;
    title: string;
    subtitle?: string;
    preview?: string;
    url?: string;
    metrics?: string[];
    product?: {
      price: string | null;
      currency: string | null;
      imageUrl: string | null;
      specs: string | null;
      availability: "in_stock" | "out_of_stock" | "unknown";
      seller: string;
      observedAt: string;
    };
  }[];
  followUps?: { label: string; prompt: string }[];
};
