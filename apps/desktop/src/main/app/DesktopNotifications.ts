import { notificationTarget, type NotificationTarget } from "@muse-clone/client-core";
import * as Electron from "electron";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import iconPath from "../../../build/icon.png?asset";
import type { NotifyFrame } from "../pc/DeviceLink.logic.ts";
import { fromAppPage } from "../pc/DeviceLink.logic.ts";
import {
  alreadySeen,
  DEFAULT_NOTIFICATION_PREFS,
  externalOf,
  noticeAllowed,
  parseNotificationPrefs,
  RecentOpens,
  toastXml,
  type NotificationPrefs,
} from "./DesktopNotifications.logic.ts";
import { openLink, parseOpenLink } from "./DesktopOpenLink.logic.ts";

/**
 * Native notifications: the API's notices (pc/DeviceLink.ts `onNotify`) as system notifications,
 * and clicking one opens Mates where it points (notificationTarget, the phone's order).
 *
 * A notice isn't shown when Settings → Notifications turns its kind off on this computer, or when
 * you're in the window looking at that very chat (the page says which chat is open with
 * `mates:current-chat`), or at all with "Show notifications on this computer" off. The settings
 * come from the page and are kept in notification-prefs.json, so Mates started at login with no
 * window still knows them; the badge (DesktopBadge.ts) and the PC link's hello read them too.
 *
 * Windows: the toast is written as XML that launches a mates://open link (DesktopOpenLink.logic.ts),
 * so clicking it in the Action Center after Mates quit starts Mates in the right place. While Mates
 * runs, the toast's click event can arrive as well as the link; the same target opened twice in a
 * few seconds counts once (RecentOpens).
 *
 * A link with no chat to open (a reminder's web page) goes to the browser; everything else brings
 * the window forward and hands the page the target (`openInMates`).
 */

const prefsFile = () => NodePath.join(Electron.app.getPath("userData"), "notification-prefs.json");

/** The kept settings, or the defaults. Readable before the page sends any (started at login). */
export function readNotificationPrefs(): NotificationPrefs {
  try {
    return parseNotificationPrefs(JSON.parse(NodeFS.readFileSync(prefsFile(), "utf8"))) ?? DEFAULT_NOTIFICATION_PREFS;
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

function savePrefs(prefs: NotificationPrefs) {
  try {
    NodeFS.writeFileSync(prefsFile(), JSON.stringify(prefs));
  } catch {
    // Not kept: they still apply until Mates quits, and the page sends them again next time.
  }
}

/** Notifications held until they're closed: one that's garbage-collected loses its click. */
const KEEP_AT_MOST = 50;

export function installNotifications({
  appOrigins,
  onNotify,
  openInMates,
}: {
  appOrigins: string[];
  onNotify: (listener: (frame: NotifyFrame) => void) => () => void;
  /** Brings the window forward and hands its page the target. */
  openInMates: (target: NotificationTarget) => void;
}) {
  let prefs = readNotificationPrefs();
  const prefsListeners = new Set<(prefs: NotificationPrefs) => void>();
  // The chat on screen in the main window, and which page said so.
  let current: { contentsId: number; chatId: string | null } | null = null;
  const shown = new Set<Electron.Notification>();
  const opens = new RecentOpens();
  // A file Windows can read for the toast's picture; inside the app's archive it can't, and the
  // installed app's own icon shows instead.
  const toastIcon = iconPath.includes(".asar") ? undefined : iconPath;

  const isApp = (event: Electron.IpcMainEvent) => event.senderFrame?.parent === null && fromAppPage(event.senderFrame?.url, appOrigins);

  Electron.ipcMain.on("mates:notification-prefs", (event, value: unknown) => {
    const next = isApp(event) ? parseNotificationPrefs(value) : null;
    if (!next) return;
    if (JSON.stringify(next) === JSON.stringify(prefs)) return;
    savePrefs(next);
    prefs = next;
    for (const listener of prefsListeners) listener(next);
  });

  Electron.ipcMain.on("mates:current-chat", (event, chatId: unknown) => {
    if (!isApp(event)) return;
    current = { contentsId: event.sender.id, chatId: typeof chatId === "string" ? chatId : null };
  });

  /** Opens where a notice points, once per click. */
  const open = (target: NotificationTarget) => {
    if (target.kind === "none" || !opens.fresh(target, Date.now())) return;
    const external = externalOf(target);
    if (external) return void Electron.shell.openExternal(external);
    openInMates(target);
  };

  const show = (frame: NotifyFrame) => {
    // Tell the page, shown or not, so its counts (What mates did) catch up now rather than on the next poll.
    for (const window of Electron.BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send("mates:notice");
    }
    if (!Electron.Notification.isSupported() || !noticeAllowed(frame.data, prefs)) return;
    const target = notificationTarget(frame.data);
    const focused = Electron.BrowserWindow.getFocusedWindow();
    const onScreen = focused !== null && current !== null && focused.webContents.id === current.contentsId;
    if (alreadySeen(target, { focused: onScreen, chatId: current?.chatId ?? null })) return;

    const silent = !prefs.sound;
    const notification = new Electron.Notification({
      title: frame.title,
      body: frame.body,
      silent,
      icon: iconPath,
      ...(process.platform === "win32" ? { toastXml: toastXml({ title: frame.title, body: frame.body, launch: openLink(frame.data), silent, icon: toastIcon }) } : {}),
    });
    const forget = () => void shown.delete(notification);
    notification.on("click", () => {
      forget();
      open(target);
    });
    notification.on("close", forget);
    notification.on("failed", forget);
    shown.add(notification);
    // Long-lived toasts may never say they closed; keep the newest only.
    if (shown.size > KEEP_AT_MOST) shown.delete(shown.values().next().value!);
    notification.show();
  };

  onNotify(show);

  return {
    /** The settings now: the badge and the PC link's hello follow them. */
    prefs: () => prefs,
    /** Called with the settings each time the page changes them. Returns the unsubscribe. */
    onPrefs(listener: (prefs: NotificationPrefs) => void) {
      prefsListeners.add(listener);
      return () => void prefsListeners.delete(listener);
    },
    /** A mates://open link (a toast clicked after Mates quit, or any mates://open link): opens where it points. */
    openLink(link: string) {
      const target = parseOpenLink(link);
      if (target) open(target);
    },
  };
}
