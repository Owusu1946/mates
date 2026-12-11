import { useEffect, useState } from "react";
import { useAuth } from "../auth/account.ts";
import { Button } from "../components/ui/Button.tsx";
import { apiFetch } from "../lib/api.ts";
import { Switch } from "../components/ui/Switch.tsx";
import { shortcutLabel } from "./preferences.logic.ts";
import { setPreference, usePreferences } from "./preferences.ts";
import { Group, Row, Select, SettingsPage } from "./SettingsParts.tsx";

import { platform } from "../platform.ts";

const PLATFORM = platform.os;

export function ComputerSettings() {
  const { desktop, privacy } = usePreferences();
  const [choices, setChoices] = useState<string[]>([desktop.summonShortcut]);
  useEffect(() => {
    let live = true;
    platform.appInfo().then((info) => live && info && setChoices(info.shortcutChoices));
    return () => {
      live = false;
    };
  }, []);
  if (!platform.isDesktop) return <SettingsPage title="This computer"><Group><p className="text-sm text-ink-soft">Open the desktop app to manage startup, global shortcuts and screen access.</p></Group></SettingsPage>;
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
      <CodeFolders />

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

type Folder = { projectId: string; name: string; path: string };

/**
 * Folders your mates may work in on this computer, GitHub or not (T3 Code's project with a
 * `workspaceRoot`). The work happens right in the folder, so you see it there when it's done.
 */
function CodeFolders() {
  const { getToken } = useAuth();
  const code = window.mates.code as typeof window.mates.code | undefined;
  const [folders, setFolders] = useState<Folder[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    code?.folders().then((list) => live && setFolders(list), () => undefined);
    return () => {
      live = false;
    };
  }, [code]);

  const add = async () => {
    setProblem(null);
    if (!code) return setProblem("Quit Mates fully and open it again to add folders.");
    const picked = await code.pickFolder().catch(() => null);
    if (!picked || "cancelled" in picked) return;
    setBusy(true);
    try {
      const status = await window.mates.pc.status();
      if (!status?.deviceId) return setProblem("Sign in on this computer first.");
      const response = await apiFetch(() => getToken(), "/v1/code-projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: picked.name, deviceId: status.deviceId }) });
      const body = (await response.json().catch(() => null)) as { project?: { id: string }; error?: { message?: string } } | null;
      if (!response.ok || !body?.project) return setProblem(body?.error?.message ?? "The folder couldn’t be added. Try again.");
      setFolders(await code.addFolder({ projectId: body.project.id, name: picked.name, path: picked.path }));
    } catch {
      setProblem("The folder couldn’t be added. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // Forgets the folder here and its project with the API; the folder itself stays as it is.
  const remove = async (folder: Folder) => {
    if (!code) return;
    setFolders(await code.removeFolder(folder.projectId));
    await apiFetch(() => getToken(), `/v1/code-projects/${folder.projectId}`, { method: "DELETE" }).catch(() => undefined);
  };

  return (
    <Group title="Folders" description="Any folder, GitHub or not. Mates work directly in it, so their changes are there when they finish; nothing is committed or pushed.">
      {folders.map((folder) => (
        <Row key={folder.projectId} label={folder.name} hint={folder.path}>
          <Button size="sm" variant="ghost" onClick={() => void remove(folder)}>
            Remove
          </Button>
        </Row>
      ))}
      <Row label={folders.length ? "Add another folder" : "Add a folder"} hint={problem ?? "Ask any mate to work in it by its name."}>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void add()}>
          {busy ? "Adding…" : "Choose folder…"}
        </Button>
      </Row>
    </Group>
  );
}
