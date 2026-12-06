import { createClerkBridge } from "@clerk/electron";
import { storage } from "@clerk/electron/storage";
import * as Electron from "electron";
import * as NodeURL from "node:url";
import { applyAppIdentity } from "./app/DesktopAppIdentity.ts";
import { startLifecycle } from "./app/DesktopLifecycle.ts";
import { installDesktopPrefs, launchedHidden } from "./app/DesktopPrefs.ts";
import { APP_HOST, APP_ORIGIN, APP_SCHEME } from "./app/DesktopScheme.logic.ts";
import { registerDevProtocolClient, serveRenderer } from "./app/DesktopScheme.ts";
import { installTray } from "./app/DesktopTray.ts";
import { installWebLinkGuards } from "./app/DesktopWebLinks.ts";
import { shortcutLabel } from "./summon/SummonWindow.logic.ts";
import { installNotch } from "./notch/NotchWindow.ts";
import { installHandoffs, installSummon } from "./summon/SummonWindow.ts";
import { installScreenCapture } from "./summon/ScreenCapture.ts";
import { installApplicationMenu } from "./window/DesktopApplicationMenu.ts";
import { createMainWindow, followAppearance } from "./window/DesktopWindow.ts";
import { installPageView, isPageContents } from "./window/DesktopPageView.ts";
import { installComputerView, isComputerContents } from "./window/DesktopComputerView.ts";
import { installDeviceLink } from "./pc/DeviceLink.ts";
import { installBadge } from "./app/DesktopBadge.ts";
import { installNotifications, readNotificationPrefs } from "./app/DesktopNotifications.ts";

/** Where the app is put together. Each module owns one concern; this only wires them in order. */

const preload = NodeURL.fileURLToPath(new URL("../preload/index.cjs", import.meta.url));
const rendererRoot = NodeURL.fileURLToPath(new URL("../renderer", import.meta.url));
// The dev server in development; installed, the bundled pages on mates://app.
const url = process.env.ELECTRON_RENDERER_URL ?? APP_ORIGIN;
// Packaged Linux builds take their icon from the .desktop entry; unpackaged ones need it on the window.
const icon = !Electron.app.isPackaged && process.platform === "linux" ? NodeURL.fileURLToPath(new URL("../../build/icon.png", import.meta.url)) : undefined;

applyAppIdentity();

// Settings' choices about the app itself, applied once everything they touch exists.
let prefs: ReturnType<typeof installDesktopPrefs> | null = null;
// Native notifications; mates://open links reach them once the app is ready.
let notifications: ReturnType<typeof installNotifications> | null = null;

const primary = startLifecycle({
  onReady: ({ showMain }) => {
    serveRenderer(rendererRoot);
    installWebLinkGuards(url, (contents) => isPageContents(contents) || isComputerContents(contents));
    installPageView();
    installComputerView();
    installApplicationMenu();
    followAppearance();
    const handoffs = installHandoffs();
    const openInMates = (handoff: Parameters<typeof handoffs.deliver>[1]) => handoffs.deliver(showMain(), handoff);
    // On a MacBook with a notch, the shortcut opens the notch on that screen; elsewhere, the pill.
    // "Look at my screen" from the bar or the notch: their pages, on the app's own origins, only.
    const appOrigins = [...new Set([APP_ORIGIN, url].map((origin) => { const parsed = new URL(origin); return `${parsed.protocol}//${parsed.host}`; }))];
    installScreenCapture(appOrigins);
    // This PC's link to Mates (pc/DeviceLink.ts): connects once the main page signs in, or at once
    // with the device secret it kept, so it works with no window (started at login, in the tray).
    // Its hello carries this PC's notifications switch, kept by the notifications below.
    const link = installDeviceLink(appOrigins, { notifyOn: () => (notifications?.prefs() ?? readNotificationPrefs()).show });
    // Its notices as system notifications; a click opens Mates where the notice points.
    const native = installNotifications({ appOrigins, onNotify: link.onNotify, openInMates: (target) => openInMates({ mateId: null, target }) });
    notifications = native;
    // How many results need you, on the taskbar button or the Dock.
    installBadge(appOrigins, { badgeOn: () => native.prefs().badge, onChange: (listener) => native.onPrefs(listener) });
    const notch = installNotch({ preload, url }, { openInMates });
    const summon = installSummon({ preload, url }, { openInMates, intercept: notch.toggle });
    void installTray({ showMain, summon: summon.toggle, summonLabel: summon.shortcut && shortcutLabel(summon.shortcut, process.platform) });
    prefs = installDesktopPrefs({ summon, notch });
  },
  quitOnClose: () => prefs?.quitOnClose() ?? false,
  // Started at login: the tray and the PC link, no window until it's opened from the tray.
  startHidden: launchedHidden,
  openLink: (link) => notifications?.openLink(link),
  openWindow: () => createMainWindow({ preload, url, icon }),
});

if (primary) {
  // Signing in (desktop-app.md, Signing in): the Mates session, encrypted with the system's keystore,
  // and Apple or Google finishing in the system browser and coming back on mates://app/. It
  // registers the scheme, so it runs before Electron is ready; our lifecycle owns the one-copy lock.
  const clerk = createClerkBridge({
    storage: storage({ name: "mates-session" }),
    renderer: { scheme: APP_SCHEME, host: APP_HOST },
    manageSingleInstanceLock: false,
    userAgent: `Mates/${Electron.app.getVersion()}`,
  });
  registerDevProtocolClient();
  Electron.app.on("before-quit", () => clerk.cleanup());
}
