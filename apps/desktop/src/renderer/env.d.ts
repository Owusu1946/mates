/** apps/desktop/.env (see .env.example): public values only. */
interface ImportMetaEnv {
  readonly VITE_CLERK_PUBLISHABLE_KEY?: string;
  readonly VITE_CLERK_FRONTEND_API_HOST?: string;
  readonly VITE_API_URL?: string;
}

/** One picture of your screen, named for what it shows ("Front window.jpg", "Whole screen.jpg", "Selected area.jpg"). */
type ScreenShot = { name: string; data: Uint8Array<ArrayBuffer>; width: number; height: number };

/** This PC's link: off (signed out), connecting, online, or offline and retrying. */
type PcLinkStatus = { state: "off" | "connecting" | "online" | "offline"; paused: boolean; deviceId: string };

/** What the preload puts on window (src/preload/index.ts). */
interface Window {
  mates: {
    platform: "win32" | "darwin" | "linux" | string;
    setColorScheme(scheme: "system" | "light" | "dark"): void;
    /** The summon bar's page only. */
    summon: {
      resize(height: number): void;
      hide(): void;
      openInMates(handoff: { mateId: string | null }): void;
      onShown(listener: () => void): () => void;
    };
    /** The notch's page only: take the pointer over the shape, the keyboard while open, and hand-offs. */
    notch: {
      setInteractive(interactive: boolean): void;
      focus(): void;
      blur(): void;
      openInMates(handoff: { mateId: string | null }): void;
      onToggle(listener: () => void): () => void;
    };
    /**
     * The summon bar's and the notch's look at your screen (main/summon/ScreenCapture.ts): the window
     * you were in, sharp, the whole screen, small, and "Screen details.json"; JPEGs under 4 MB each.
     */
    screen: {
      permission(): Promise<"granted" | "denied" | "not-determined" | "restricted" | "unknown">;
      capture(): Promise<{ shots: ScreenShot[]; details: string } | { error: "permission" | "failed" } | { error: "private"; app: string }>;
      /** Drag over part of the screen; it comes back captured sharp, or cancelled. */
      area(): Promise<{ shot: ScreenShot } | { cancelled: true } | { error: "permission" | "failed" }>;
      /** A mate's marks (its screen card) drawn over what it looked at; "moved" when that window isn't in front any more. */
      point(point: import("./data/sampleCrew.ts").ScreenPoint): Promise<{ shown: number; steps: number } | { error: "moved" | "none" }>;
      clearPoint(): void;
      openSettings(): void;
      /** The glow along the screen's edges: on while the eye is, off when it isn't. */
      glow(request: { state: "off" | "armed" | "watching"; tint: string; name: string }): void;
    };
    /** Your computer's live view (the API's noVNC link) in its own sandboxed view, laid over `bounds`. */
    computer: {
      show(url: string, bounds: { x: number; y: number; width: number; height: number }, visible: boolean): void;
      close(): void;
    };
    /** The page panel beside the chat: a web page in its own sandboxed view, laid over `place`. */
    pages: {
      open(url: string): void;
      place(bounds: { x: number; y: number; width: number; height: number }, visible: boolean): void;
      act(action: "back" | "forward" | "reload" | "stop"): void;
      openExternal(): void;
      close(): void;
      onState(listener: (state: { url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; error?: string }) => void): () => void;
    };
    /**
     * This PC's link to Mates (main/pc/DeviceLink.ts). connect hands over the API and a fresh
     * sign-in token, at sign-in and whenever onTokenNeeded asks; disconnect is for signing out (it
     * also forgets the PC's device secret, which signOutPc in remote/pc.ts revokes with the API).
     */
    pc: {
      connect(request: { apiUrl: string; token: string }): void;
      disconnect(): void;
      status(): Promise<PcLinkStatus | null>;
      setPaused(paused: boolean): Promise<PcLinkStatus | null>;
      onStatus(listener: (status: PcLinkStatus) => void): () => void;
      onTokenNeeded(listener: () => void): () => void;
    };
    /** Settings → This computer and Keyboard: open at login, closing, the summon shortcut, the notch. */
    setDesktopPrefs(prefs: { openAtLogin: boolean; startHidden: boolean; keepRunning: boolean; summonShortcut: string; notch: boolean }): void;
    /**
     * Native notifications on this computer: Settings → Notifications, the chat on screen (a notice
     * about it isn't shown while you're in the window), the count of results that need you (the
     * taskbar or Dock badge), and a notice arriving, so counts can catch up.
     */
    notifications: {
      setPrefs(prefs: { show: boolean; done: boolean; needsYou: boolean; friends: boolean; sound: boolean; badge: boolean }): void;
      setCurrentChat(chatId: string | null): void;
      setBadge(count: number): void;
      onNotice(listener: () => void): () => void;
    };
    appInfo(): Promise<{ version: string; shortcut: string | null; shortcutChoices: string[] }>;
    /** A conversation handed over from the summon bar, or where a clicked notification points, if one is waiting. */
    takeHandoff(): Promise<{ mateId: string | null; target?: import("@muse-clone/client-core").NotificationTarget } | null>;
    onHandoff(listener: () => void): () => void;
    /** Whether the main window is full screen (on a Mac, the traffic lights are hidden then). */
    onFullScreen(listener: (fullScreen: boolean) => void): () => void;
  };
}
