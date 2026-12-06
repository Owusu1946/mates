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

/**
 * This PC's link to Mates (apps/api/src/pc/pc-link.ts, where the protocol is written down): a
 * WebSocket the app keeps open while you're signed in, so mates can use this computer. It answers
 * `info` and `ping`, and on Windows the screen methods in PcDesktop.ts, but those only once the user
 * has let mates see the screen (the `screen` grant, sent with `ready` and again when it changes).
 *
 * Sign-in: the main process never holds the Clerk session, only a short-lived token per connect.
 * The page calls `window.mates.pc.connect({ apiUrl, token })` once signed in. Each later connect
 * (backoff, waking from sleep, the network coming back) asks the page for a fresh token with
 * `mates:pc-token-needed`, and the page answers by calling connect again. With no page open
 * (the window closed to the tray), the link waits for one and retries on its backoff.
 * Signing out calls `window.mates.pc.disconnect()`, which closes it and stops retrying.
 *
 * Device secret: a link made with a token gets a device secret in `ready`. It's kept in
 * pc-link.json under userData with the API's URL, encrypted by the system (safeStorage; not kept
 * at all where only plain-text storage is available). With it, the link starts as soon as the app
 * does and reconnects with no page open: started at login in the tray, or the window closed. A
 * refused secret (4401: revoked or rotated) is dropped and the page is asked for a token again.
 * Signing out forgets it here, and the page revokes it (DELETE /v1/pc/:id/secret).
 *
 * Notifications: the hello carries this PC's timezone and its notifications switch (`notifyOn`,
 * Settings → Notifications; the page also tells the API at once with PATCH /v1/pc/:id), the app says
 * `active` about once a minute while the person is using the PC (so their phone stays quiet), and
 * the API's `notify` frames go to whoever subscribed with `onNotify` (native notifications, later).
 * Each notice is acknowledged (`notified`), so it isn't sent again when the link comes back, and
 * one already shown in the last 30 minutes isn't passed on again.
 *
 * The PC's id is made once and kept in pc-device.json under userData, with paused, so a pause
 * survives restarts. If the API says the id belongs to another account (someone else signed in on
 * this PC before), a new id is made and the link tries again.
 */

const deviceFile = () => NodePath.join(Electron.app.getPath("userData"), "pc-device.json");

function readDevice(): DeviceFile {
  let raw: string | null = null;
  try {
    raw = NodeFS.readFileSync(deviceFile(), "utf8");
  } catch {
    // First run.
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
    // Not kept: the link still works, it just won't remember across restarts.
  }
}

const linkFile = () => NodePath.join(Electron.app.getPath("userData"), "pc-link.json");

/** The kept device secret, decrypted, and the API it's for; null when there's none or it can't be read. */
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
    // Another user's keystore, or a damaged file: link with a token, as on first run.
    return null;
  }
}

/** Keeps the secret, encrypted; where the system can't encrypt it, it isn't kept at all. */
function writeSecret(apiUrl: string, secret: string) {
  const encrypted = Electron.safeStorage.isEncryptionAvailable() && !(process.platform === "linux" && Electron.safeStorage.getSelectedStorageBackend() === "basic_text");
  if (!encrypted) return forgetSecret();
  try {
    NodeFS.writeFileSync(linkFile(), JSON.stringify({ apiUrl, sealed: Electron.safeStorage.encryptString(secret).toString("base64") }), { mode: 0o600 });
  } catch {
    // Not kept: the link still works while a page is open to hand over tokens.
  }
}

function forgetSecret() {
  try {
    NodeFS.rmSync(linkFile(), { force: true });
  } catch {
    // It can't be removed; the API refuses a revoked secret anyway.
  }
}

export function installDeviceLink(appOrigins: string[], { notifyOn }: { notifyOn: () => boolean }) {
  let device = readDevice();
  let state: LinkState = "off";
  // A kept secret links at once, with no page.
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
  // A reconnect waiting for the page's token: a token, null when none came in time, undefined when superseded.
  let tokenWait: { resolve: (token: string | null | undefined) => void; timer: ReturnType<typeof setTimeout> } | null = null;

  // What the user lets mates use on this PC, as the API last said. Nothing until it says so.
  let grants: Record<string, boolean> = {};
  // Checked once: whether this PC can drive its screen (Windows, with the driver's native package).
  const screen = screenSupported();
  const pcDesktop = createPcDesktop();
  const handlers = new Map<string, Handler>([
    ["info", () => ({ name: NodeOS.hostname(), platform: process.platform, appVersion: Electron.app.getVersion(), paused: device.paused, capabilities: screen ? ["screen"] : [] })],
    ["ping", () => ({ pong: true, at: new Date().toISOString() })],
    // No `exec`: mates never get a shell or the files on this PC.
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
      // Closing; onclose takes it from here.
    }
  };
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

  /** Drops the socket without retrying from its close. */
  const drop = () => {
    const old = socket;
    socket = null;
    stopTimers();
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close(1000);
      } catch {
        // Already closed.
      }
    }
  };

  /** A fresh token from the page, or null when none comes in time. */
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

  /** Connects again: with the kept secret when there is one, otherwise with a fresh token from the page. */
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
        device: { id: device.id, name: NodeOS.hostname(), platform: process.platform, appVersion: Electron.app.getVersion(), capabilities: screen ? ["screen"] : [] },
        paused: device.paused,
        timezone: localTimezone(),
        // This PC's own switch (Settings → Notifications), as kept in the main process.
        notifications: notifyOn(),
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
        // A token hello gets a new secret: kept, so the next link needs no page.
        if (frame.deviceSecret && apiUrl) {
          kept = { apiUrl, secret: frame.deviceSecret };
          writeSecret(apiUrl, frame.deviceSecret);
        }
        setPaused(frame.paused, false);
        setState("online");
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          // Asleep, cut off or a dead proxy: no word back in time means close and start over.
          if (Date.now() - heardAt > SILENT_MS) return ws.close(4000);
          send({ type: "ping" });
        }, PING_EVERY_MS);
        // In use: tell the API now and about once a minute, so the phone stays quiet meanwhile.
        const sayActive = () => {
          if (state === "online" && inUse(Electron.powerMonitor.getSystemIdleTime())) send({ type: "active" });
        };
        sayActive();
        clearInterval(activeTimer);
        activeTimer = setInterval(sayActive, ACTIVE_EVERY_MS);
      } else if (frame.type === "notify") {
        // Acknowledged even when already shown, so the API stops sending it again.
        send({ type: "notified", id: frame.id });
        if (!shown.fresh(noticeIds(frame), Date.now())) return;
        for (const listener of notifyListeners) {
          try {
            listener(frame);
          } catch {
            // One listener failing doesn't stop the others.
          }
        }
      } else if (frame.type === "paused") setPaused(frame.paused, false);
      else if (frame.type === "grants") grants = frame.grants;
      else if (frame.type === "call") void answerCall(frame, handlers, device.paused, undefined, guard).then(send);
    };
    ws.onerror = () => {
      // onclose follows.
    };
    ws.onclose = (event) => {
      if (socket !== ws) return;
      socket = null;
      stopTimers();
      if (event.code === NOT_YOURS_CLOSE) {
        // This PC's id is another account's: this account gets a new one, and links at once.
        device = { id: randomUUID(), paused: device.paused };
        writeDevice(device);
        attempt = 0;
      }
      if (dropsSecret(event.code, usedSecret)) {
        // Revoked or rotated: forget it, and ask the page for a token straight away.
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

  const isApp = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => event.senderFrame?.parent === null && fromAppPage(event.senderFrame?.url, appOrigins);

  Electron.ipcMain.on("mates:pc-connect", (event, value: unknown) => {
    if (!isApp(event) || !value || typeof value !== "object") return;
    const { apiUrl: url, token } = value as { apiUrl?: unknown; token?: unknown };
    if (typeof url !== "string" || !linkUrl(url) || typeof token !== "string" || !token) return;
    enabled = true;
    // A different API (another build, another account's server) starts over.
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
    // Signed out: the secret goes with the session (the page revokes it with the API).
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

  // Asleep, the socket is usually dead without knowing it: start over on waking and unlocking.
  Electron.powerMonitor.on("resume", connectNow);
  Electron.powerMonitor.on("unlock-screen", () => {
    if (state !== "online") connectNow();
  });
  // The network coming back: Electron has no event for it in the main process, so look every few
  // seconds and skip the rest of the backoff when it returns. (The page also reconnects on "online".)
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
    // Ends the mates' sessions and stops the driver, if a screen call ever loaded it.
    void pcDesktop.shutdown();
  });

  // Started with a kept secret (at login, in the tray): link now, without waiting for a page.
  if (enabled) connectNow();

  /** Notices from the API, for native notifications. Returns the unsubscribe. */
  const onNotify = (listener: (frame: NotifyFrame) => void) => {
    notifyListeners.add(listener);
    return () => void notifyListeners.delete(listener);
  };

  return { status, onNotify };
}

/** This PC's IANA timezone, or nothing when the runtime can't say. */
function localTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}
