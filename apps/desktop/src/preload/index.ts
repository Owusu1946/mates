import { exposeClerkBridge } from "@clerk/electron/preload";
import { contextBridge, ipcRenderer } from "electron";

exposeClerkBridge();

function subscribe(channel: string, listener: () => void) {
  const handler = () => listener();
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.off(channel, handler);
}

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
  computer: {
    show: (url: string, bounds: unknown, visible: boolean) => ipcRenderer.send("mates:computer-view", url, bounds, visible),
    close: () => ipcRenderer.send("mates:computer-view-close"),
  },
  screen: {
    permission: () => ipcRenderer.invoke("mates:screen-permission"),
    capture: () => ipcRenderer.invoke("mates:screen-capture"),
    area: () => ipcRenderer.invoke("mates:screen-area"),
    point: (point: unknown) => ipcRenderer.invoke("mates:screen-point", point),
    clearPoint: () => ipcRenderer.send("mates:screen-point-clear"),
    openSettings: () => ipcRenderer.send("mates:screen-settings"),
    glow: (request: unknown) => ipcRenderer.send("mates:screen-glow", request),
  },
  // A project's running app in the side panel (main/code/AppPreview.ts).
  appPreview: {
    place: (projectId: string, bounds: unknown, visible: boolean) => ipcRenderer.send("mates:app-preview-place", projectId, bounds, visible),
    dock: (projectId: string) => ipcRenderer.send("mates:app-preview-dock", projectId),
    float: (projectId: string) => ipcRenderer.send("mates:app-preview-float", projectId),
    leave: (projectId: string) => ipcRenderer.send("mates:app-preview-leave", projectId),
    act: (projectId: string, action: string) => ipcRenderer.send("mates:app-preview-action", projectId, action),
    stop: (projectId: string) => ipcRenderer.send("mates:app-preview-stop", projectId),
    onOpen: (listener: (preview: unknown) => void) => {
      const handler = (_event: unknown, preview: unknown) => listener(preview);
      ipcRenderer.on("mates:app-preview-open", handler);
      return () => ipcRenderer.off("mates:app-preview-open", handler);
    },
    onState: (listener: (state: unknown) => void) => {
      const handler = (_event: unknown, state: unknown) => listener(state);
      ipcRenderer.on("mates:app-preview-state", handler);
      return () => ipcRenderer.off("mates:app-preview-state", handler);
    },
    onClosed: (listener: (projectId: unknown) => void) => {
      const handler = (_event: unknown, projectId: unknown) => listener(projectId);
      ipcRenderer.on("mates:app-preview-closed", handler);
      return () => ipcRenderer.off("mates:app-preview-closed", handler);
    },
  },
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
  /** Repos linked to folders here, where mates can code (main/code/CodeHost.ts). */
  code: {
    repos: () => ipcRenderer.invoke("mates:code-repos"),
    link: () => ipcRenderer.invoke("mates:code-repos-link"),
    unlink: (repo: string) => ipcRenderer.invoke("mates:code-repos-unlink", repo),
    folders: () => ipcRenderer.invoke("mates:code-folders"),
    pickFolder: () => ipcRenderer.invoke("mates:code-folder-pick"),
    addFolder: (folder: { projectId: string; name: string; path: string }) => ipcRenderer.invoke("mates:code-folder-add", folder),
    removeFolder: (projectId: string) => ipcRenderer.invoke("mates:code-folder-remove", projectId),
    folderInfo: (projectId: string) => ipcRenderer.invoke("mates:code-folder-info", projectId),
    diff: (projectId: string, source: unknown) => ipcRenderer.invoke("mates:code-diff", projectId, source),
    commits: (projectId: string) => ipcRenderer.invoke("mates:code-commits", projectId),
  },
  /** Your own terminals in a project folder on this computer (main/code/CodeHost.ts, host/terminals.ts). */
  terminal: {
    open: (projectId: string, id: string, size: { cols: number; rows: number }, label: string) => ipcRenderer.invoke("mates:terminal-open", projectId, id, size, label),
    list: (projectId: string) => ipcRenderer.invoke("mates:terminal-list", projectId),
    scripts: (projectId: string) => ipcRenderer.invoke("mates:terminal-scripts", projectId),
    write: (id: string, data: string) => ipcRenderer.send("mates:terminal-input", id, data),
    resize: (id: string, cols: number, rows: number) => ipcRenderer.send("mates:terminal-resize", id, cols, rows),
    close: (id: string) => ipcRenderer.send("mates:terminal-close", id),
    onData: (listener: (id: string, data: string) => void) => {
      const handler = (_event: unknown, id: unknown, data: unknown) => typeof id === "string" && typeof data === "string" && listener(id, data);
      ipcRenderer.on("mates:terminal-data", handler);
      return () => ipcRenderer.off("mates:terminal-data", handler);
    },
    onExit: (listener: (id: string, code: number) => void) => {
      const handler = (_event: unknown, id: unknown, code: unknown) => typeof id === "string" && listener(id, Number(code));
      ipcRenderer.on("mates:terminal-exit", handler);
      return () => ipcRenderer.off("mates:terminal-exit", handler);
    },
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
