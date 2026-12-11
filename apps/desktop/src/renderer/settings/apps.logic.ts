export type AppConnection = { slug: string; name: string; logo?: string; connected: boolean; noAuth: boolean; status: string };

export type AppState = "ready" | "connected" | "connecting" | "reconnect" | "available";

export function appState(app: AppConnection, connecting = false): AppState {
  if (app.noAuth) return "ready";
  if (connecting && !app.connected) return "connecting";
  if (app.connected) return "connected";
  if (app.status === "EXPIRED" || app.status === "FAILED") return "reconnect";
  return "available";
}

export const STATE_LABEL: Record<AppState, string> = {
  ready: "Ready to use",
  connected: "Connected",
  connecting: "Finish in your browser",
  reconnect: "Needs reconnecting",
  available: "Not connected",
};

export function sortApps(apps: AppConnection[]): AppConnection[] {
  const rank = (app: AppConnection) => ({ reconnect: 0, connecting: 1, connected: 2, ready: 3, available: 4 })[appState(app)];
  return apps.map((app, at) => ({ app, at })).sort((a, b) => rank(a.app) - rank(b.app) || a.at - b.at).map(({ app }) => app);
}

export function joinPages(pages: { apps: AppConnection[] }[]): AppConnection[] {
  const seen = new Set<string>();
  return pages.flatMap((page) => page.apps).filter((app) => !seen.has(app.slug) && Boolean(seen.add(app.slug)));
}

/** Native windows proxy catalogue logos; browsers load their public HTTPS URLs directly. */
export const logoSrc = (logo: string | undefined, browser = false) => (logo?.startsWith("https://") ? (browser ? logo : `mates://app/logo?src=${encodeURIComponent(logo)}`) : undefined);

export const usableApps = (apps: AppConnection[]) => apps.filter((app) => app.connected || app.noAuth);
