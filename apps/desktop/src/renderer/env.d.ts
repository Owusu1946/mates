interface ImportMetaEnv {
  readonly VITE_CLERK_PUBLISHABLE_KEY?: string;
  readonly VITE_CLERK_FRONTEND_API_HOST?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_BROWSER_APP_CALLBACK_URL?: string;
}

type ScreenShot = { name: string; data: Uint8Array<ArrayBuffer>; width: number; height: number };

type PcLinkStatus = { state: "off" | "connecting" | "online" | "offline"; paused: boolean; deviceId: string };

type AppPreviewOpen = { projectId: string; name: string; url: string };
type AppPreviewState = { projectId: string; url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; pip: boolean; error?: string };

interface Window {
  mates: {
    platform: "win32" | "darwin" | "linux" | string;
    setColorScheme(scheme: "system" | "light" | "dark"): void;
    summon: {
      resize(height: number): void;
      hide(): void;
      openInMates(handoff: { mateId: string | null }): void;
      onShown(listener: () => void): () => void;
    };
    notch: {
      setInteractive(interactive: boolean): void;
      focus(): void;
      blur(): void;
      openInMates(handoff: { mateId: string | null }): void;
      onToggle(listener: () => void): () => void;
    };
    screen: {
      permission(): Promise<"granted" | "denied" | "not-determined" | "restricted" | "unknown">;
      capture(): Promise<{ shots: ScreenShot[]; details: string } | { error: "permission" | "failed" } | { error: "private"; app: string }>;
      area(): Promise<{ shot: ScreenShot } | { cancelled: true } | { error: "permission" | "failed" }>;
      point(point: import("./data/sampleCrew.ts").ScreenPoint): Promise<{ shown: number; steps: number } | { error: "moved" | "none" }>;
      clearPoint(): void;
      openSettings(): void;
      glow(request: { state: "off" | "armed" | "watching"; tint: string; name: string }): void;
    };
    computer: {
      show(url: string, bounds: { x: number; y: number; width: number; height: number }, visible: boolean): void;
      close(): void;
    };
    appPreview: {
      place(projectId: string, bounds: { x: number; y: number; width: number; height: number }, visible: boolean): void;
      dock(projectId: string): void;
      float(projectId: string): void;
      leave(projectId: string): void;
      act(projectId: string, action: "back" | "forward" | "reload" | "stop" | "external"): void;
      stop(projectId: string): void;
      onOpen(listener: (preview: AppPreviewOpen) => void): () => void;
      onState(listener: (state: AppPreviewState) => void): () => void;
      onClosed(listener: (projectId: string) => void): () => void;
    };
    pages: {
      open(url: string): void;
      place(bounds: { x: number; y: number; width: number; height: number }, visible: boolean): void;
      act(action: "back" | "forward" | "reload" | "stop"): void;
      openExternal(): void;
      close(): void;
      onState(listener: (state: { url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; error?: string }) => void): () => void;
    };
    pc: {
      connect(request: { apiUrl: string; token: string }): void;
      disconnect(): void;
      status(): Promise<PcLinkStatus | null>;
      setPaused(paused: boolean): Promise<PcLinkStatus | null>;
      onStatus(listener: (status: PcLinkStatus) => void): () => void;
      onTokenNeeded(listener: () => void): () => void;
    };
    code: {
      repos(): Promise<{ repo: string; path: string }[]>;
      link(): Promise<{ linked: { repo: string; path: string } } | { cancelled: true } | { error: string }>;
      unlink(repo: string): Promise<{ repo: string; path: string }[]>;
      folders(): Promise<{ projectId: string; name: string; path: string }[]>;
      pickFolder(): Promise<{ path: string; name: string } | { cancelled: true }>;
      addFolder(folder: { projectId: string; name: string; path: string }): Promise<{ projectId: string; name: string; path: string }[]>;
      removeFolder(projectId: string): Promise<{ projectId: string; name: string; path: string }[]>;
      /** A folder project on this computer: where it is, and its branch when it's a Git repo. */
      folderInfo(projectId: string): Promise<{ path: string; branch: string | null } | null>;
      /** A Git folder's diff for one source (main/code/CodeDiff.ts); `base` names the branch a branch is compared with. */
      diff(
        projectId: string,
        source: { kind: "run"; runId: string } | { kind: "uncommitted" } | { kind: "branch" } | { kind: "commit"; sha: string },
      ): Promise<{ files: { path: string; patch: string; additions?: number; deletions?: number }[]; truncated: boolean; base: string | null } | { error: string }>;
      /** The branch's commits since it left its base, newest first. */
      commits(projectId: string): Promise<{ commits: { sha: string; subject: string; committedAt: string }[]; truncated: boolean }>;
    };
    /** Your own terminals in a project folder on this computer. */
    terminal: {
      /** Opens it, or finds it open: what it has printed so far, and whether it has exited. */
      open(projectId: string, id: string, size: { cols: number; rows: number }, label: string): Promise<{ history: string; exited: number | null } | { error: string }>;
      list(projectId: string): Promise<{ id: string; label: string }[]>;
      scripts(projectId: string): Promise<{ name: string; command: string }[]>;
      write(id: string, data: string): void;
      resize(id: string, cols: number, rows: number): void;
      close(id: string): void;
      onData(listener: (id: string, data: string) => void): () => void;
      onExit(listener: (id: string, code: number) => void): () => void;
    };
    setDesktopPrefs(prefs: { openAtLogin: boolean; startHidden: boolean; keepRunning: boolean; summonShortcut: string; notch: boolean }): void;

    notifications: {
      setPrefs(prefs: { show: boolean; done: boolean; needsYou: boolean; friends: boolean; sound: boolean; badge: boolean }): void;
      setCurrentChat(chatId: string | null): void;
      setBadge(count: number): void;
      onNotice(listener: () => void): () => void;
    };
    appInfo(): Promise<{ version: string; shortcut: string | null; shortcutChoices: string[] }>;

    takeHandoff(): Promise<{ mateId: string | null; target?: import("@muse-clone/client-core").NotificationTarget } | null>;
    onHandoff(listener: () => void): () => void;
    onFullScreen(listener: (fullScreen: boolean) => void): () => void;
  };
}
