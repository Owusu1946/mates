import { platform } from "../platform.ts";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef } from "react";
import { useAppearance } from "../theme/appearance.ts";
import { ranCommand, type ShellTab } from "./projectTerminals.ts";
import { terminalTheme } from "./TerminalView.tsx";

const DIM = (text: string) => `\r\n\x1b[2m${text}\x1b[0m\r\n`;

/**
 * One of your terminals: a real shell in the project folder (host/terminals.ts), typed into here.
 * Opening it again (another run, the drawer closed, the window reloaded) shows what it printed
 * so far and carries on; a script tab runs its command once, when the terminal first opens.
 */
export function ShellView({ projectId, tab, visible }: { projectId: string; tab: ShellTab; visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<{ term: Terminal; fit: FitAddon } | null>(null);
  const { dark, theme } = useAppearance();
  const { id, label } = tab;
  const command = useRef(tab.command);

  useEffect(() => {
    const api = platform.terminal;
    if (!api) return;
    const term = new Terminal({
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--font-mono"),
      fontSize: 12,
      lineHeight: 1.25,
      cursorBlink: true,
      scrollback: 10_000,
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
      // No WebGL here: xterm draws with the DOM instead.
    }
    terminal.current = { term, fit };
    if (host.current?.offsetParent) fit.fit();

    // Output can arrive while it opens: held until then, unless the history it opens with has it.
    let opened = false;
    let early = "";
    const stopData = api.onData((from, data) => {
      if (from !== id) return;
      if (opened) term.write(data);
      else early += data;
    });
    const stopExit = api.onExit((from, code) => from === id && term.write(DIM(code < 0 ? "The terminal stopped with Mates’ coder." : `Exited with code ${code}. Close this tab, or open a new terminal.`)));
    const typed = term.onData((data) => api.write(id, data));
    const resized = term.onResize(({ cols, rows }) => api.resize(id, cols, rows));

    void api.open(projectId, id, { cols: term.cols, rows: term.rows }, label).then((result) => {
      if ("error" in result) {
        term.write(DIM(result.error));
        return;
      }
      opened = true;
      term.write(result.history || early);
      if (result.exited !== null) term.write(DIM(`Exited with code ${result.exited}.`));
      // A script tab runs its command the first time only.
      if (command.current && !result.history) {
        api.write(id, `${command.current}\r`);
        command.current = undefined;
        ranCommand(projectId, id);
      }
      if (visible) term.focus();
    });

    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (host.current?.offsetParent) fit.fit();
      });
    });
    observer.observe(host.current!);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      stopData();
      stopExit();
      typed.dispose();
      resized.dispose();
      term.dispose();
      terminal.current = null;
    };
    // The shell is the same for as long as this tab lives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, id]);

  useEffect(() => {
    if (terminal.current) terminal.current.term.options.theme = terminalTheme();
  }, [dark, theme]);

  useEffect(() => {
    if (!visible) return;
    requestAnimationFrame(() => {
      terminal.current?.fit.fit();
      terminal.current?.term.focus();
    });
  }, [visible]);

  return <div ref={host} className="h-full w-full overflow-hidden px-3 py-2" />;
}
