import { runRequest } from "../chat/background-chat";

type ApiPreview = { status: string; link: string | null; place?: "cloud" | "device"; error: string | null };

/** What opening a project's app came to: its private link, or that it opened on the computer it's on. */
export type OpenedApp = { place: "cloud"; link: string } | { place: "device" };

/** How long a cloud app may take to start before the phone stops waiting (the desktop's limit too). */
const START_MS = 4 * 60_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Starts a project's app, or finds the one already running (a fresh one when a run has changed the
 * project since). A cloud app comes back as a link for the phone to open; a folder on a computer
 * runs and opens there, in a Mates window, since the app only exists on that computer.
 */
export async function openApp(getToken: () => Promise<string | null>, projectId: string): Promise<OpenedApp> {
  const path = `code-projects/${encodeURIComponent(projectId)}/preview`;
  let { preview } = await runRequest<{ preview: ApiPreview }>(getToken, path, { restart: false });
  if (preview.place === "device") return { place: "device" };
  const deadline = Date.now() + START_MS;
  while (preview.status === "starting" && Date.now() < deadline) {
    await sleep(2_000);
    preview = (await runRequest<{ preview: ApiPreview | null }>(getToken, path)).preview ?? preview;
  }
  if (preview.status === "live" && preview.link) return { place: "cloud", link: preview.link };
  throw new Error(preview.error ?? "It's taking a while to start. Try again in a minute.");
}
