import type { Selection } from "../sidebar/Sidebar.logic.ts";

/** Keep workspace navigation in the fragment so static hosting needs no route per chat. */
export function browserSelection(): Selection | null {
  const match = /^#(chat|place|repo|run)\/(.+)$/.exec(window.location.hash);
  if (!match) return null;
  const kind = match[1];
  if (kind !== "chat" && kind !== "place" && kind !== "repo" && kind !== "run") return null;
  try {
    return { kind, id: decodeURIComponent(match[2]!) };
  } catch {
    return null;
  }
}

export function navigateBrowser(selection: Selection, replace = false) {
  const hash = `#${selection.kind}/${encodeURIComponent(selection.id)}`;
  if (window.location.hash === hash) return;
  if (replace) window.history.replaceState(null, "", hash);
  else window.history.pushState(null, "", hash);
}
