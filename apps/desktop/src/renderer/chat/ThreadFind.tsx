import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import type { ThreadState } from "../remote/thread.ts";

function findRanges(root: HTMLElement, query: string) {
  const ranges: Range[] = [];
  if (!query.trim()) return ranges;
  for (const message of root.querySelectorAll('[id^="message-"]')) {
    const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node.parentElement?.closest('button, input, textarea, svg, [aria-hidden="true"]')
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes: Text[] = [];
    let next = walker.nextNode();
    while (next) {
      nodes.push(next as Text);
      next = walker.nextNode();
    }
    const text = nodes
      .map((node) => node.data)
      .join("");
    const needle = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    for (const match of text.matchAll(needle)) {
      const start = match.index;
      const length = match[0].length;
      const range = document.createRange();
      let offset = 0;
      let began = false;
      for (const node of nodes) {
        if (!began && start < offset + node.length) {
          range.setStart(node, start - offset);
          began = true;
        }
        if (began && start + length <= offset + node.length) {
          range.setEnd(node, start + length - offset);
          break;
        }
        offset += node.length;
      }
      ranges.push(range);
    }
  }
  return ranges;
}

export function ThreadFind({ openRequest = 0, contentKey, history, onClose }: { openRequest?: number; contentKey: string; history: ThreadState; onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [ranges, setRanges] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  const selectedRange = useRef<Range | null>(null);
  const [navigationRequest, setNavigationRequest] = useState(0);
  const [focusRequest, setFocusRequest] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    onClose();
  };
  const step = (direction: number) => {
    setNavigationRequest((request) => request + 1);
    setIndex((held) => (ranges.length ? (held + direction + ranges.length) % ranges.length : 0));
  };
  useEffect(() => {
    if (!openRequest) return;
    setFocusRequest(0);
    setOpen(true);
  }, [openRequest]);

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('[aria-modal="true"], [role="menu"]') || bar.current?.closest("[inert]")) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setOpen(true);
        setFocusRequest((request) => request + 1);
      } else if (
        open &&
        (event.key === "F3" ||
          ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g") ||
          (event.key === "Enter" && event.target === input.current))
      ) {
        event.preventDefault();
        step(event.shiftKey ? -1 : 1);
      } else if (open && event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  useEffect(() => {
    if (open && focusRequest) {
      input.current?.focus();
      input.current?.select();
    }
  }, [open, focusRequest]);
  useEffect(() => {
    if (open && query.trim() && history.hasMore && !history.loadingEarlier && !history.earlierError) history.loadEarlier();
  }, [open, query, history.hasMore, history.loadingEarlier, history.earlierError, contentKey]);
  useEffect(() => {
    const root = bar.current?.closest<HTMLElement>(".chat-column");
    const next = open && root ? findRanges(root, query) : [];
    const held = selectedRange.current;
    const previous = held ? next.findIndex((range) => range.startContainer === held.startContainer && range.startOffset === held.startOffset) : -1;
    setRanges(next);
    setIndex(Math.max(0, previous));
    if (typeof Highlight !== "undefined") CSS.highlights.set("mates-find", new Highlight(...next));
    return () => {
      if (typeof Highlight !== "undefined") CSS.highlights.delete("mates-find");
    };
  }, [open, query, contentKey]);
  useEffect(() => {
    const selected = ranges[index];
    if (!open || !selected) return;
    selectedRange.current = selected;
    const row = selected.startContainer.parentElement?.closest<HTMLElement>('[id^="message-"]');
    row?.setAttribute("data-find-active", "true");
    if (typeof Highlight === "undefined") row?.classList.add("thread-find-fallback");
    if (navigationRequest || !history.hasMore || history.earlierError) row?.scrollIntoView({ block: "center", behavior: "instant" });
    if (typeof Highlight !== "undefined") CSS.highlights.set("mates-find-active", new Highlight(selected));
    return () => {
      row?.removeAttribute("data-find-active");
      row?.classList.remove("thread-find-fallback");
      if (typeof Highlight !== "undefined") CSS.highlights.delete("mates-find-active");
    };
  }, [open, ranges, index, navigationRequest, history.hasMore, history.earlierError]);

  return (
    <div
      ref={bar}
      hidden={!open}
      role="search"
      aria-label="Find in conversation"
      className="thread-find pointer-events-auto absolute top-full right-3 z-30 mt-2 w-[min(24rem,calc(100%-1.5rem))] rounded-surface border border-line bg-raised px-2 py-1"
    >
      <div className="flex min-w-0 items-center gap-1">
        <Icon name="search" size={16} className="mx-1 shrink-0 text-ink-soft max-[700px]:hidden" />
        <input
          ref={input}
          type="search"
          aria-label="Find in conversation"
          placeholder="Find in conversation"
          maxLength={200}
          value={query}
          onChange={(event) => {
            selectedRange.current = null;
            setNavigationRequest(0);
            setQuery(event.target.value);
            setIndex(0);
          }}
          className="h-9 min-w-0 flex-1 bg-transparent px-1 text-sm outline-none [&::-webkit-search-cancel-button]:appearance-none"
        />
        <span role="status" className="shrink-0 px-1 text-xs text-ink-soft tabular-nums">
          {query ? (ranges.length ? `${index + 1}/${ranges.length}` : "0/0") : ""}
        </span>
        <Button
          variant="ghost-muted"
          size="icon-sm"
          icon="chevronUp"
          aria-label="Previous match"
          disabled={!ranges.length}
          onClick={() => step(-1)}
        />
        <Button
          variant="ghost-muted"
          size="icon-sm"
          icon="chevronDown"
          aria-label="Next match"
          disabled={!ranges.length}
          onClick={() => step(1)}
        />
        <Button variant="ghost-muted" size="icon-sm" icon="x" aria-label="Close conversation search" onClick={close} />
      </div>
      {query && (history.hasMore || history.earlierError) && (
        <p className="px-2 pt-1 text-xs text-ink-soft">
          {history.earlierError ? (
            <>
              {history.earlierError}{" "}
              <button type="button" className="underline" onClick={history.retryEarlier}>
                Try again
              </button>
            </>
          ) : (
            "Searching earlier messages…"
          )}
        </p>
      )}
    </div>
  );
}
