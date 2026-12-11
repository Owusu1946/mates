type DesktopPreferences = Parameters<Window["mates"]["setDesktopPrefs"]>[0];
type Bounds = { x: number; y: number; width: number; height: number };
type PageState = { url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean; error?: string };

const native = (): Window["mates"] | undefined => window.mates;

/** Capabilities the shared renderer can rely on; browser builds never emulate desktop features. */
export const platform = {
  get kind() { return native() ? "desktop" as const : "browser" as const; },
  get os() { return native()?.platform ?? "web"; },
  get code() { return native()?.code; },
  get terminal() { return native()?.terminal; },
  get isDesktop() { return Boolean(native()); },
  get usesMetaKey() { return native()?.platform === "darwin" || (!native() && /Mac|iPhone|iPad/.test(navigator.platform)); },
  get hasNativePages() { return Boolean(native()); },
  get hasLiveComputerView() { return Boolean(native()); },
  setColorScheme(scheme: "system" | "light" | "dark") { native()?.setColorScheme(scheme); },
  setDesktopPreferences(preferences: DesktopPreferences) { native()?.setDesktopPrefs(preferences); },
  setNotificationPreferences(preferences: Parameters<Window["mates"]["notifications"]["setPrefs"]>[0]) { native()?.notifications.setPrefs(preferences); },
  notifications: {
    setBadge(count: number) { native()?.notifications.setBadge(count); },
    setCurrentChat(chatId: string | null) { native()?.notifications.setCurrentChat(chatId); },
    onNotice(listener: () => void) { return native()?.notifications.onNotice(listener) ?? (() => {}); },
  },
  pc: {
    status() { return native()?.pc.status() ?? Promise.resolve(null); },
    onStatus(listener: (status: PcLinkStatus) => void) { return native()?.pc.onStatus(listener) ?? (() => {}); },
    setPaused(paused: boolean) { return native()?.pc.setPaused(paused) ?? Promise.resolve(null); },
  },
  appInfo() { return native()?.appInfo() ?? Promise.resolve(null); },
  onFullScreen(listener: (fullScreen: boolean) => void) { return native()?.onFullScreen(listener) ?? (() => {}); },
  takeHandoff() { return native()?.takeHandoff() ?? Promise.resolve(null); },
  onHandoff(listener: () => void) { return native()?.onHandoff(listener) ?? (() => {}); },
  pages: {
    open(url: string) {
      native()?.pages.open(url);
    },
    close() { native()?.pages.close(); },
    place(bounds: Bounds, visible: boolean) { native()?.pages.place(bounds, visible); },
    act(action: "back" | "forward" | "reload" | "stop") { native()?.pages.act(action); },
    openExternal(url?: string) {
      const desktop = native();
      if (desktop) desktop.pages.openExternal();
      else if (url && /^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener,noreferrer");
    },
    onState(listener: (state: PageState) => void) { return native()?.pages.onState(listener) ?? (() => {}); },
  },
  computer: {
    show(url: string, bounds: Bounds, visible: boolean) { native()?.computer.show(url, bounds, visible); },
    close() { native()?.computer.close(); },
  },
};

export const isBrowser = !window.mates;
