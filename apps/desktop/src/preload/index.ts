import { exposeClerkBridge } from "@clerk/electron/preload";
import { contextBridge, ipcRenderer } from "electron";

// Clerk's narrow bridge: the session token kept by the app (encrypted on disk), and Apple or
// Google sign-in opened in the system browser. Only a window's main frame may use it.
exposeClerkBridge();

/** Listens to one message from the app; the returned function stops listening. */
function subscribe(channel: string, listener: () => void) {
  const handler = () => listener();
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.off(channel, handler);
}

/**
 * The only things a page can reach in the app: which system it's on, the colour scheme, the
 * summon bar's few controls, and conversations handed over from the bar. Nothing here can reach
 * Node or the disk, and the app checks everything a page sends.
 */
contextBridge.exposeInMainWorld("mates", {
  platform: process.platform,
  setColorScheme: (scheme: string) => ipcRenderer.send("mates:color-scheme", scheme),
  summon: {
    resize: (height: number) => ipcRenderer.send("mates:summon-resize", height),
    hide: () => ipcRenderer.send("mates:summon-hide"),
    openInMates: (handoff: unknown) => ipcRenderer.send("mates:summon-open", handoff),
    onShown: (listener: () => void) => subscribe("mates:summon-shown", listener),
  },
  notch: {
    setInteractive: (interactive: boolean) => ipcRenderer.send("mates:notch-interactive", interactive),
    focus: () => ipcRenderer.send("mates:notch-focus"),
    blur: () => ipcRenderer.send("mates:notch-blur"),
    openInMates: (handoff: unknown) => ipcRenderer.send("mates:notch-open", handoff),
    onToggle: (listener: () => void) => subscribe("mates:notch-toggle", listener),
  },
  /** Your computer's live view beside the chat (main/window/DesktopComputerView.ts). */
  computer: {
    show: (url: string, bounds: unknown, visible: boolean) => ipcRenderer.send("mates:computer-view", url, bounds, visible),
    close: () => ipcRenderer.send("mates:computer-view-close"),
  },
  /** "Look at my screen" from the summon bar or the notch (main/summon/ScreenCapture.ts). */
  screen: {
    permission: () => ipcRenderer.invoke("mates:screen-permission"),
    capture: () => ipcRenderer.invoke("mates:screen-capture"),
    area: () => ipcRenderer.invoke("mates:screen-area"),
    point: (point: unknown) => ipcRenderer.invoke("mates:screen-point", point),
    clearPoint: () => ipcRenderer.send("mates:screen-point-clear"),
    openSettings: () => ipcRenderer.send("mates:screen-settings"),
    glow: (request: unknown) => ipcRenderer.send("mates:screen-glow", request),
  },
  /** The page panel: a web page beside the chat (main/window/DesktopPageView.ts). */
  pages: {
    open: (url: string) => ipcRenderer.send("mates:page-open", url),
    place: (bounds: unknown, visible: boolean) => ipcRenderer.send("mates:page-bounds", bounds, visible),
    act: (action: string) => ipcRenderer.send("mates:page-action", action),
    openExternal: () => ipcRenderer.send("mates:page-external"),
    close: () => ipcRenderer.send("mates:page-close"),
    onState: (listener: (state: unknown) => void) => {
      const handler = (_event: unknown, state: unknown) => listener(state);
      ipcRenderer.on("mates:page-state", handler);
      return () => ipcRenderer.off("mates:page-state", handler);
    },
  },
  /** This PC's link to Mates (main/pc/DeviceLink.ts): the main page connects it once signed in. */
  pc: {
    connect: (request: unknown) => ipcRenderer.send("mates:pc-connect", request),
    disconnect: () => ipcRenderer.send("mates:pc-disconnect"),
    status: () => ipcRenderer.invoke("mates:pc-status"),
    setPaused: (paused: boolean) => ipcRenderer.invoke("mates:pc-set-paused", paused),
    onStatus: (listener: (status: unknown) => void) => {
      const handler = (_event: unknown, status: unknown) => listener(status);
      ipcRenderer.on("mates:pc-status", handler);
      return () => ipcRenderer.off("mates:pc-status", handler);
    },
    onTokenNeeded: (listener: () => void) => subscribe("mates:pc-token-needed", listener),
  },
  setDesktopPrefs: (prefs: unknown) => ipcRenderer.send("mates:desktop-prefs", prefs),
  /** Native notifications (main/app/DesktopNotifications.ts) and the badge (main/app/DesktopBadge.ts). */
  notifications: {
    setPrefs: (prefs: unknown) => ipcRenderer.send("mates:notification-prefs", prefs),
    setCurrentChat: (chatId: string | null) => ipcRenderer.send("mates:current-chat", chatId),
    setBadge: (count: number) => ipcRenderer.send("mates:badge", count),
    onNotice: (listener: () => void) => subscribe("mates:notice", listener),
  },
  appInfo: () => ipcRenderer.invoke("mates:app-info"),
  takeHandoff: () => ipcRenderer.invoke("mates:take-handoff"),
  onHandoff: (listener: () => void) => subscribe("mates:handoff-ready", listener),
  onFullScreen: (listener: (fullScreen: boolean) => void) => {
    const handler = (_event: unknown, fullScreen: unknown) => listener(fullScreen === true);
    ipcRenderer.on("mates:full-screen", handler);
    return () => ipcRenderer.off("mates:full-screen", handler);
  },
});
