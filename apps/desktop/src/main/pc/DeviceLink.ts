import * as Electron from "electron";
import { randomUUID } from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import {
  ACTIVE_EVERY_MS,
  answerCall,
  backoffDelay,
  dropsSecret,
  fromAppPage,
  helloWithSecret,
  inUse,
  linkUrl,
  noticeIds,
  NOT_YOURS_CLOSE,
  parseDeviceFile,
  parseLinkFile,
  parseServerFrame,
  PING_EVERY_MS,
  READY_MS,
  ShownNotices,
  SILENT_MS,
  TOKEN_WAIT_MS,
  type DeviceFile,
  type Handler,
  type LinkState,
  type NotifyFrame,
  type PcStatus,
} from "./DeviceLink.logic.ts";
import { createPcDesktop, screenSupported } from "./PcDesktop.ts";
import { refuseScreen } from "./PcDesktop.logic.ts";
import { installCodeHost } from "../code/CodeHost.ts";



const deviceFile = () => NodePath.join(Electron.app.getPath("userData"), "pc-device.json");

function readDevice(): DeviceFile {
  let raw: string | null = null;
  try {
    raw = NodeFS.readFileSync(deviceFile(), "utf8");
  } catch {
  }
  const saved = parseDeviceFile(raw);
  if (saved) return saved;
  const fresh = { id: randomUUID(), paused: false };
  writeDevice(fresh);
  return fresh;
}

function writeDevice(device: DeviceFile) {
  try {
    NodeFS.writeFileSync(deviceFile(), JSON.stringify(device));
  } catch {
  }
}

const linkFile = () => NodePath.join(Electron.app.getPath("userData"), "pc-link.json");

function readSecret(): { apiUrl: string; secret: string } | null {
  let raw: string | null = null;
  try {
    raw = NodeFS.readFileSync(linkFile(), "utf8");
  } catch {
    return null;
  }
  const saved = parseLinkFile(raw);
  if (!saved || !Electron.safeStorage.isEncryptionAvailable()) return null;
  try {
    return { apiUrl: saved.apiUrl, secret: Electron.safeStorage.decryptString(Buffer.from(saved.sealed, "base64")) };
  } catch {
    return null;
  }
}

function writeSecret(apiUrl: string, secret: string) {
  const encrypted = Electron.safeStorage.isEncryptionAvailable() && !(process.platform === "linux" && Electron.safeStorage.getSelectedStorageBackend() === "basic_text");
  if (!encrypted) return forgetSecret();
  try {
    NodeFS.writeFileSync(linkFile(), JSON.stringify({ apiUrl, sealed: Electron.safeStorage.encryptString(secret).toString("base64") }), { mode: 0o600 });
  } catch {
  }
}

function forgetSecret() {
  try {
    NodeFS.rmSync(linkFile(), { force: true });
  } catch {
  }
}

export function installDeviceLink(appOrigins: string[], { notifyOn }: { notifyOn: () => boolean }) {
  let device = readDevice();
  let state: LinkState = "off";
  let kept = readSecret();
  let enabled = kept !== null;
  let apiUrl: string | null = null;
  let socket: WebSocket | null = null;
  let attempt = 0;
  let heardAt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let activeTimer: ReturnType<typeof setInterval> | undefined;
  const notifyListeners = new Set<(frame: NotifyFrame) => void>();
  const shown = new ShownNotices();
  let tokenWait: { resolve: (token: string | null | undefined) => void; timer: ReturnType<typeof setTimeout> } | null = null;

  let grants: Record<string, boolean> = {};
  const screen = screenSupported();
  const pcDesktop = createPcDesktop();
  // What this computer can do for mates: see the screen, and code (when the coder shipped with the app).
  const capabilities = () => [...(screen ? ["screen"] : []), ...(codeHost.available ? ["code"] : [])];
  const handlers = new Map<string, Handler>([
    ["info", () => ({ name: NodeOS.hostname(), platform: process.platform, appVersion: Electron.app.getVersion(), paused: device.paused, capabilities: capabilities() })],
    ["ping", () => ({ pong: true, at: new Date().toISOString() })],
    ...pcDesktop.handlers,
  ]);
  const guard = (method: string) => refuseScreen(method, { supported: screen, granted: grants.screen === true });

  const status = (): PcStatus => ({ state, paused: device.paused, deviceId: device.id });
  const broadcast = (channel: string, ...args: unknown[]) => {
    for (const window of Electron.BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(channel, ...args);
    }
  };
  const setState = (next: LinkState) => {
    if (state === next) return;
    state = next;
    broadcast("mates:pc-status", status());
  };
  const send = (frame: unknown) => {
    if (socket?.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(JSON.stringify(frame));
    } catch {
    }
  };
  const isApp = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => event.senderFrame?.parent === null && fromAppPage(event.senderFrame?.url, appOrigins);
  const codeHost = installCodeHost({ send, isApp });
  for (const [method, handler] of codeHost.handlers) handlers.set(method, handler);
  codeHost.onReposChange((codeRepos) => send({ type: "repos", codeRepos }));

  const setPaused = (paused: boolean, tellApi: boolean) => {
    if (device.paused !== paused) {
      device = { ...device, paused };
      writeDevice(device);
      broadcast("mates:pc-status", status());
    }
    if (tellApi) send({ type: "state", paused });
  };

  const stopTimers = () => {
    clearTimeout(retryTimer);
    clearTimeout(readyTimer);
    clearInterval(pingTimer);
    clearInterval(activeTimer);
    retryTimer = readyTimer = pingTimer = activeTimer = undefined;
  };

  const drop = () => {
    const old = socket;
    socket = null;
    stopTimers();
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close(1000);
      } catch {
      }
    }
  };

  const askForToken = () =>
    new Promise<string | null | undefined>((resolve) => {
      if (tokenWait) {
        clearTimeout(tokenWait.timer);
        tokenWait.resolve(undefined);
      }
      const timer = setTimeout(() => {
        tokenWait = null;
        resolve(null);
      }, TOKEN_WAIT_MS);
      tokenWait = { resolve: (token) => resolve(token), timer };
      broadcast("mates:pc-token-needed");
    });

  const scheduleRetry = () => {
    if (!enabled) return setState("off");
    setState("offline");
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => void reconnect(), backoffDelay(attempt++));
  };

  const reconnect = async () => {
    if (!enabled) return;
    drop();
    setState("connecting");
    const withSecret = helloWithSecret(kept, apiUrl);
    if (withSecret) {
      apiUrl = withSecret.apiUrl;
      return open({ deviceSecret: withSecret.deviceSecret });
    }
    const token = await askForToken();
    if (token === undefined || !enabled || socket) return;
    if (!token) return scheduleRetry();
    open({ token });
  };

  const open = (auth: { token: string } | { deviceSecret: string }) => {
    const url = apiUrl && linkUrl(apiUrl);
    if (!url) return setState("off");
    const usedSecret = "deviceSecret" in auth;
    drop();
    setState("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      return scheduleRetry();
    }
    socket = ws;
    heardAt = Date.now();
    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: "hello",
        ...auth,
        device: { id: device.id, name: NodeOS.hostname(), platform: process.platform, appVersion: Electron.app.getVersion(), capabilities: capabilities() },
        paused: device.paused,
        timezone: localTimezone(),

        notifications: notifyOn(),
        codeRepos: codeHost.repos(),
      }));
      readyTimer = setTimeout(() => ws.close(4408), READY_MS);
    };
    ws.onmessage = (message) => {
      heardAt = Date.now();
      const frame = parseServerFrame(message.data);
      if (!frame) return;
      if (frame.type === "ready") {
        clearTimeout(readyTimer);
        attempt = 0;
        grants = frame.grants;
        if (frame.deviceSecret && apiUrl) {
          kept = { apiUrl, secret: frame.deviceSecret };
          writeSecret(apiUrl, frame.deviceSecret);
        }
        setPaused(frame.paused, false);
        setState("online");
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (Date.now() - heardAt > SILENT_MS) return ws.close(4000);
          send({ type: "ping" });
        }, PING_EVERY_MS);
        const sayActive = () => {
          if (state === "online" && inUse(Electron.powerMonitor.getSystemIdleTime())) send({ type: "active" });
        };
        sayActive();
        clearInterval(activeTimer);
        activeTimer = setInterval(sayActive, ACTIVE_EVERY_MS);
      } else if (frame.type === "notify") {
        send({ type: "notified", id: frame.id });
        if (!shown.fresh(noticeIds(frame), Date.now())) return;
        for (const listener of notifyListeners) {
          try {
            listener(frame);
          } catch {
          }
        }
      } else if (frame.type === "paused") setPaused(frame.paused, false);
      else if (frame.type === "grants") grants = frame.grants;
      else if (frame.type === "call") void answerCall(frame, handlers, device.paused, undefined, guard).then(send);
    };
    ws.onerror = () => {
    };
    ws.onclose = (event) => {
      if (socket !== ws) return;
      socket = null;
      stopTimers();
      if (event.code === NOT_YOURS_CLOSE) {
        device = { id: randomUUID(), paused: device.paused };
        writeDevice(device);
        attempt = 0;
      }
      if (dropsSecret(event.code, usedSecret)) {
        kept = null;
        forgetSecret();
        attempt = 0;
      }
      scheduleRetry();
    };
  };

  const connectNow = () => {
    if (!enabled) return;
    attempt = 0;
    clearTimeout(retryTimer);
    void reconnect();
  };

  Electron.ipcMain.on("mates:pc-connect", (event, value: unknown) => {
    if (!isApp(event) || !value || typeof value !== "object") return;
    const { apiUrl: url, token } = value as { apiUrl?: unknown; token?: unknown };
    if (typeof url !== "string" || !linkUrl(url) || typeof token !== "string" || !token) return;
    enabled = true;
    if (apiUrl !== url) {
      apiUrl = url;
      drop();
    }
    if (tokenWait) {
      clearTimeout(tokenWait.timer);
      const wait = tokenWait;
      tokenWait = null;
      return wait.resolve(token);
    }
    if (socket) return;
    clearTimeout(retryTimer);
    open({ token });
  });

  Electron.ipcMain.on("mates:pc-disconnect", (event) => {
    if (!isApp(event)) return;
    enabled = false;
    kept = null;
    forgetSecret();
    if (tokenWait) {
      clearTimeout(tokenWait.timer);
      tokenWait.resolve(undefined);
      tokenWait = null;
    }
    drop();
    setState("off");
  });

  Electron.ipcMain.handle("mates:pc-status", (event) => (isApp(event) ? status() : null));
  Electron.ipcMain.handle("mates:pc-set-paused", (event, paused: unknown) => {
    if (!isApp(event) || typeof paused !== "boolean") return null;
    setPaused(paused, true);
    return status();
  });

  Electron.powerMonitor.on("resume", connectNow);
  Electron.powerMonitor.on("unlock-screen", () => {
    if (state !== "online") connectNow();
  });
  let networkUp = Electron.net.isOnline();
  const watchNetwork = setInterval(() => {
    const up = Electron.net.isOnline();
    if (up && !networkUp && enabled && state !== "online") connectNow();
    networkUp = up;
  }, 3_000);
  Electron.app.on("before-quit", () => {
    clearInterval(watchNetwork);
    enabled = false;
    drop();
    void pcDesktop.shutdown();
  });

  if (enabled) connectNow();

  const onNotify = (listener: (frame: NotifyFrame) => void) => {
    notifyListeners.add(listener);
    return () => void notifyListeners.delete(listener);
  };

  return { status, onNotify };
}

function localTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}
