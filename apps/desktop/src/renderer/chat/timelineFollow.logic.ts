export type Follow = { mode: "following" } | { mode: "away"; unseen: boolean };

export const FOLLOWING: Follow = { mode: "following" };

export function afterUserScroll(follow: Follow, atEnd: boolean): Follow {
  if (atEnd) return FOLLOWING;
  return follow.mode === "away" ? follow : { mode: "away", unseen: false };
}

export function afterNewAtEnd(follow: Follow): Follow {
  return follow.mode === "away" && !follow.unseen ? { mode: "away", unseen: true } : follow;
}

const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);
export const isScrollKey = (key: string) => SCROLL_KEYS.has(key);

export const AT_END_PX = 48;
export const atEnd = (scrollHeight: number, scrollTop: number, clientHeight: number) => scrollHeight - scrollTop - clientHeight < AT_END_PX;
