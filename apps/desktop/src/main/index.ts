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
import { appPreviews, isPreviewContents } from "./code/AppPreview.ts";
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


const preload = NodeURL.fileURLToPath(new URL("../preload/index.cjs", import.meta.url));
const rendererRoot = NodeURL.fileURLToPath(new URL("../renderer", import.meta.url));
const url = process.env.ELECTRON_RENDERER_URL ?? APP_ORIGIN;
// Packaged Linux builds take their icon from the .desktop entry; unpackaged ones need it on the window.
const icon = !Electron.app.isPackaged && process.platform === "linux" ? NodeURL.fileURLToPath(new URL("../../build/icon.png", import.meta.url)) : undefined;

applyAppIdentity();

let prefs: ReturnType<typeof installDesktopPrefs> | null = null;

let notifications: ReturnType<typeof installNotifications> | null = null;

const primary = startLifecycle({
  onReady: ({ showMain }) => {
    serveRenderer(rendererRoot);
    installWebLinkGuards(url, (contents) => isPageContents(contents) || isComputerContents(contents) || isPreviewContents(contents), appPreviews.openLink);
    installPageView();
    installComputerView();
    installApplicationMenu();
    followAppearance();
    const handoffs = installHandoffs();
    const openInMates = (handoff: Parameters<typeof handoffs.deliver>[1]) => handoffs.deliver(showMain(), handoff);
    const appOrigins = [...new Set([APP_ORIGIN, url].map((origin) => { const parsed = new URL(origin); return `${parsed.protocol}//${parsed.host}`; }))];
    installScreenCapture(appOrigins);



    const link = installDeviceLink(appOrigins, { notifyOn: () => (notifications?.prefs() ?? readNotificationPrefs()).show });

    const native = installNotifications({ appOrigins, onNotify: link.onNotify, openInMates: (target) => openInMates({ mateId: null, target }) });
    notifications = native;

    installBadge(appOrigins, { badgeOn: () => native.prefs().badge, onChange: (listener) => native.onPrefs(listener) });
    const notch = installNotch({ preload, url }, { openInMates });
    const summon = installSummon({ preload, url }, { openInMates, intercept: notch.toggle });
    void installTray({ showMain, summon: summon.toggle, summonLabel: summon.shortcut && shortcutLabel(summon.shortcut, process.platform) });
    prefs = installDesktopPrefs({ summon, notch });
  },
  quitOnClose: () => prefs?.quitOnClose() ?? false,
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
