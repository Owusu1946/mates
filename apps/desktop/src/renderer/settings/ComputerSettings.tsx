import { useEffect, useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Switch } from "../components/ui/Switch.tsx";
import { shortcutLabel } from "./preferences.logic.ts";
import { setPreference, usePreferences } from "./preferences.ts";
import { Group, Row, Select, SettingsPage } from "./SettingsParts.tsx";

const PLATFORM = window.mates.platform;

export function ComputerSettings() {
  const { desktop, privacy } = usePreferences();
  const [choices, setChoices] = useState<string[]>([desktop.summonShortcut]);
  useEffect(() => {
    let live = true;
    window.mates.appInfo().then((info) => live && setChoices(info.shortcutChoices));
    return () => {
      live = false;
    };
  }, []);
  const set = (change: Partial<typeof desktop>) => setPreference("desktop", change);
  return (
    <SettingsPage title="This computer" description="How Mates stays and shows up here. Starting with your computer is in Notifications.">
      {PLATFORM !== "darwin" && (
        <Group>
          <Row label="Keep running when closed" hint="Mates stays in the tray so your mates can reach you">
            <Switch label="Keep running when closed" on={desktop.keepRunning} onChange={(keepRunning) => set({ keepRunning })} />
          </Row>
        </Group>
      )}

      <Group title="Summon bar" description="Ask a mate from anywhere, without opening the window.">
        <Row label="Shortcut">
          <Select
            label="Summon shortcut"
            value={desktop.summonShortcut}
            options={choices.map((choice) => ({ value: choice, label: shortcutLabel(choice, PLATFORM) }))}
            onChange={(summonShortcut) => set({ summonShortcut })}
          />
        </Row>
        {PLATFORM === "darwin" && (
          <Row label="Live in the notch" hint="Show what your mates are doing around the notch">
            <Switch label="Live in the notch" on={desktop.notch} onChange={(notch) => set({ notch })} />
          </Row>
        )}
      </Group>

      <CodeRepos />

      <Group title="Privacy">
        <Row label="Let mates see my screen" hint="Only when you ask about what's on it. Off until you turn it on.">
          <Switch label="Let mates see my screen" on={privacy.snapshot} onChange={(snapshot) => setPreference("privacy", { snapshot })} />
        </Row>
      </Group>
    </SettingsPage>
  );
}

/**
 * Repos mates may code in on this computer. Linking one is the grant: its runs happen here, in a
 * worktree of their own, so your own checkout and its changes are never touched.
 */
function CodeRepos() {
  const [repos, setRepos] = useState<{ repo: string; path: string }[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  // An app updated without a restart has the new page but not the new bridge to the computer.
  const code = window.mates.code as typeof window.mates.code | undefined;
  useEffect(() => {
    let live = true;
    code?.repos().then((list) => live && setRepos(list), () => undefined);
    return () => {
      live = false;
    };
  }, [code]);
  const link = async () => {
    setProblem(null);
    if (!code) return setProblem("Quit Mates fully and open it again to link repos.");
    try {
      const result = await code.link();
      if ("error" in result) setProblem(result.error);
      else if ("linked" in result) setRepos((list) => [...list.filter((entry) => entry.repo.toLowerCase() !== result.linked.repo.toLowerCase()), result.linked]);
    } catch {
      setProblem("The folder couldn’t be linked. Try again.");
    }
  };
  return (
    <Group title="Code" description="Repos your mates may code in on this computer. Their work happens in a copy of their own, never in your checkout.">
      {repos.map((entry) => (
        <Row key={entry.repo} label={entry.repo} hint={entry.path}>
          <Button size="sm" variant="ghost" onClick={() => void code?.unlink(entry.repo).then(setRepos, () => setProblem("That repo couldn’t be unlinked. Try again."))}>
            Unlink
          </Button>
        </Row>
      ))}
      <Row label={repos.length ? "Link another repo" : "Link a repo"} hint={problem ?? "Pick the folder you cloned it into."}>
        <Button size="sm" variant="outline" onClick={() => void link()}>
          Choose folder…
        </Button>
      </Row>
    </Group>
  );
}
