import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { JUMP_HINT_DELAY_MS, jumpIndexForKey } from "../sidebar/Sidebar.logic.ts";
import { platform } from "../platform.ts";

type Shortcuts = {
  settingsOpen: boolean;
  onJump: (index: number) => void;
  onSearch: () => void;
  onNewChat: () => void;
  onSettings: () => void;
  onToggleSidebar: () => void;
  onCycleFocus: (backwards: boolean) => void;
  onToggleDiff: () => void;
  onToggleTerminal: () => void;
};

const MOD_KEY = platform.usesMetaKey ? "Meta" : "Control";
const isMod = (event: KeyboardEvent) => (platform.usesMetaKey ? event.metaKey : event.ctrlKey);

export function useGlobalShortcuts(shortcuts: Shortcuts): { showJumpHints: boolean } {
  const [showJumpHints, setShowJumpHints] = useState(false);
  const latest = useRef(shortcuts);
  useLayoutEffect(() => {
    latest.current = shortcuts;
  });

  useEffect(() => {
    let hintTimer: ReturnType<typeof setTimeout> | undefined;
    const hideHints = () => {
      clearTimeout(hintTimer);
      hintTimer = undefined;
      setShowJumpHints(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isMod(event) && !event.altKey && event.key === ",") {
        event.preventDefault();
        if (!event.repeat) latest.current.onSettings();
        hideHints();
        return;
      }
      if (latest.current.settingsOpen) return;
      // Keep browser tab switching, new windows, bookmarks, downloads and address-bar focus.
      if (!platform.isDesktop && event.key.toLowerCase() !== "k") return;
      if (event.key === MOD_KEY) {
        if (!event.repeat && !hintTimer) hintTimer = setTimeout(() => setShowJumpHints(true), JUMP_HINT_DELAY_MS);
        return;
      }
      if (event.key === "F6") {
        event.preventDefault();
        latest.current.onCycleFocus(event.shiftKey);
        return;
      }
      if (!isMod(event) || event.altKey) return;
      if (event.key.toLowerCase() === "b" && !event.shiftKey) {
        const target = event.target;
        if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"], [role="textbox"], [role="dialog"], [role="alertdialog"], [role="menu"], [data-focus-area="terminal"]')) return;
        event.preventDefault();
        if (!event.repeat) latest.current.onToggleSidebar();
        hideHints();
        return;
      }
      const jump = jumpIndexForKey(event.key);
      const key = event.key.toLowerCase();
      if (jump !== null) latest.current.onJump(jump);
      else if (key === "k") latest.current.onSearch();
      else if (key === "n") latest.current.onNewChat();
      else if (key === "d") latest.current.onToggleDiff();
      else if (key === "j") latest.current.onToggleTerminal();
      else {
        hideHints();
        return;
      }
      event.preventDefault();
      hideHints();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === MOD_KEY) hideHints();
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", hideHints);
    return () => {
      hideHints();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", hideHints);
    };
  }, []);

  return { showJumpHints };
}
