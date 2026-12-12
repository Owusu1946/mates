import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal, type ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef } from "react";
import { resolveColor } from "../lib/resolveColor.ts";
import { useAppearance } from "../theme/appearance.ts";
import { feedWrites, type FeedEntry } from "./terminalFeed.logic.ts";

export function terminalTheme(): ITheme {
  const ink = resolveColor("--ink");
  const red = resolveColor("--danger-ink");
  const green = resolveColor("--ok-ink");
  const yellow = resolveColor("--caution-ink");
  const blue = resolveColor("--brand");
  const dim = resolveColor("--ink-soft");
  return {
    background: resolveColor("--canvas"),
    foreground: ink,
    cursor: ink,
    selectionBackground: resolveColor("--field-line"),
    black: dim,
    red,
    green,
    yellow,
    blue,
    magenta: blue,
    cyan: blue,
    white: ink,
    brightBlack: dim,
    brightRed: red,
    brightGreen: green,
    brightYellow: yellow,
    brightBlue: blue,
    brightMagenta: blue,
    brightCyan: blue,
    brightWhite: ink,
  };
}

const LINE_MS = 45;

/**
 * The mate's commands, read only. Each entry's text may grow (a command still running): only
 * what's new is written. What was already there when it opened types out line by line; what
 * arrives after is written as it comes.
 */
export function TerminalView({ entries, visible }: { entries: FeedEntry[]; visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<{ term: Terminal; fit: FitAddon } | null>(null);
  const written = useRef<ReadonlyMap<string, string>>(new Map());
  const replayed = useRef(false);
  const queue = useRef<{ lines: string[]; timer: ReturnType<typeof setTimeout> | undefined }>({ lines: [], timer: undefined });
  const { dark, theme } = useAppearance();

  useEffect(() => {
    const term = new Terminal({
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--font-mono"),
      fontSize: 12,
      lineHeight: 1.25,
      cursorBlink: false,
      disableStdin: true,
      scrollback: 5000,
      theme: terminalTheme(),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      term.loadAddon(webgl);
    } catch {
    }
    terminal.current = { term, fit };

    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (host.current?.offsetParent) fit.fit();
      });
    });
    observer.observe(host.current!);

    const pending = queue.current;
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(pending.timer);
      // Forget the cancelled timer too: playback starts only when none is running, so a stale id
      // here would stop the next mount (StrictMode mounts twice) from ever writing anything.
      pending.timer = undefined;
      pending.lines = [];
      written.current = new Map();
      replayed.current = false;
      term.dispose();
      terminal.current = null;
    };
  }, []);

  useEffect(() => {
    const pending = queue.current;
    const { writes, next } = feedWrites(written.current, entries);
    written.current = next;
    if (!writes.length) return;
    // After the first replay, live output goes straight on, behind anything still typing out.
    if (replayed.current && !pending.timer) {
      for (const text of writes) terminal.current?.term.write(text);
      return;
    }
    replayed.current = true;
    for (const text of writes) pending.lines.push(...text.split(/(?<=\n)/));
    const pump = () => {
      const line = pending.lines.shift();
      if (line === undefined) {
        pending.timer = undefined;
        return;
      }
      terminal.current?.term.write(line);
      pending.timer = setTimeout(pump, LINE_MS);
    };
    if (!pending.timer && pending.lines.length) pump();
  }, [entries]);

  useEffect(() => {
    if (terminal.current) terminal.current.term.options.theme = terminalTheme();
  }, [dark, theme]);

  useEffect(() => {
    if (visible) requestAnimationFrame(() => terminal.current?.fit.fit());
  }, [visible]);

  return <div ref={host} className="h-full w-full overflow-hidden px-3 py-2" />;
}
