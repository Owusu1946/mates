import { useRef, useState } from "react";
import { Switch } from "../components/ui/Switch.tsx";
import type { Mate } from "../data/sampleCrew.ts";
import { useNotificationSettings, useSaveNotificationSettings } from "../remote/notificationSettings.ts";
import { useUpdatePc } from "../remote/pc.ts";
import { DEFAULT_QUIET, MODE_OPTIONS, NO_QUIET, quarterHours, quietOn, quietText, summarize, type NotificationSettingsInput } from "./notifications.logic.ts";
import { setPreference, usePreferences } from "./preferences.ts";
import { Group, Row, Select, SettingsPage } from "./SettingsParts.tsx";

const PLATFORM = window.mates.platform;

/**
 * Notifications, in two parts. This computer: whether it shows them at all (also this PC's
 * `notify` with the API), which kinds, the sound, the badge, and starting with the computer so
 * they still arrive after a restart. Your account: how often mates reach out and quiet hours,
 * kept with the API for every mate, which the phone follows too.
 */
export function NotificationsSettings({ mates }: { mates: Mate[] }) {
  return (
    <SettingsPage title="Notifications" description="What this computer shows, and when your mates may reach you.">
      <ThisComputer />
      <YourAccount mates={mates} />
    </SettingsPage>
  );
}

function ThisComputer() {
  const { notifications, desktop } = usePreferences();
  const updatePc = useUpdatePc();
  const [linkError, setLinkError] = useState<string | null>(null);
  const set = (change: Partial<typeof notifications>) => setPreference("notifications", change);

  /** Kept here at once; the API hears now too, so notices stop or start without waiting for the next link. */
  const setShow = async (show: boolean) => {
    set({ show });
    setLinkError(null);
    const status = await window.mates.pc.status().catch(() => null);
    if (!status?.deviceId || status.state === "off") return;
    try {
      await updatePc(status.deviceId, { notify: show });
    } catch {
      setLinkError("Saved here. Mates will catch up when this computer next connects.");
    }
  };

  const off = !notifications.show;
  return (
    <Group title="This computer" description={off ? "Off here, so your phone gets them instead." : "While you're using this computer, your phone stays quiet."}>
      <Row label="Show notifications on this computer" hint={linkError ? <span role="alert" className="text-danger-ink">{linkError}</span> : "Even with the window closed"}>
        <Switch label="Show notifications on this computer" on={notifications.show} onChange={(show) => void setShow(show)} />
      </Row>
      <Row label="A mate needs you" hint="An OK, a sign-in or a question">
        <Switch label="A mate needs you" disabled={off} on={notifications.needsYou} onChange={(needsYou) => set({ needsYou })} />
      </Row>
      <Row label="A mate is done" hint="With what it did">
        <Switch label="A mate is done" disabled={off} on={notifications.done} onChange={(done) => set({ done })} />
      </Row>
      <Row label="A friend's mate asks something">
        <Switch label="Friends" disabled={off} on={notifications.friends} onChange={(friends) => set({ friends })} />
      </Row>
      <Row label="Play a sound">
        <Switch label="Play a sound" disabled={off} on={notifications.sound} onChange={(sound) => set({ sound })} />
      </Row>
      <Row label={PLATFORM === "darwin" ? "Badge on the Dock" : "Badge on the taskbar"} hint="How many things need you">
        <Switch label="Badge" on={notifications.badge} onChange={(badge) => set({ badge })} />
      </Row>
      <Row label="Start Mates when you sign in to your computer" hint="So notifications still arrive after a restart">
        <Switch label="Start Mates when you sign in to your computer" on={desktop.openAtLogin} onChange={(openAtLogin) => setPreference("desktop", { openAtLogin })} />
      </Row>
      <Row label="Start in the background" hint={PLATFORM === "darwin" ? "Without opening the window" : "In the tray, without opening the window"}>
        <Switch label="Start in the background" disabled={!desktop.openAtLogin} on={desktop.startHidden} onChange={(startHidden) => setPreference("desktop", { startHidden })} />
      </Row>
    </Group>
  );
}

function YourAccount({ mates }: { mates: Mate[] }) {
  const mateIds = mates.map((mate) => mate.id);
  const { settings, loading, error } = useNotificationSettings(mateIds);
  const save = useSaveNotificationSettings();
  // What you just chose, shown while it saves; the loaded settings take over once it has.
  const [draft, setDraft] = useState<NotificationSettingsInput | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Only the latest change ends the saving state, when changes overlap.
  const latest = useRef(0);
  const summary = settings ? summarize(settings) : null;

  const title = "Your account";
  const description = summary ? `Your phone follows these too. Times are in ${summary.timezone}.` : "Your phone follows these too.";
  if (!mates.length) return null;
  if (loading) {
    return (
      <Group title={title} description={description}>
        <div className="m-3.5 h-24 animate-pulse rounded-lg bg-soft" />
      </Group>
    );
  }
  if (error || !summary) {
    return (
      <Group title={title} description={description}>
        <Row label={<span role="alert" className="text-danger-ink">{error ?? "Couldn’t load your notification settings."}</span>} />
      </Group>
    );
  }

  const shown: NotificationSettingsInput = draft ?? summary;
  const change = async (next: Partial<NotificationSettingsInput>) => {
    const input = { ...shown, ...next };
    const turn = ++latest.current;
    setDraft(input);
    setSaving(true);
    setSaveError(null);
    try {
      await save(mateIds, input);
    } catch (failure) {
      if (turn === latest.current) setSaveError(failure instanceof Error ? failure.message : "Couldn’t save that. Try again.");
    } finally {
      if (turn === latest.current) {
        setSaving(false);
        setDraft(null);
      }
    }
  };
  const quiet = quietOn(shown);
  const status = saveError ? <span role="alert" className="text-danger-ink">{saveError}</span> : saving ? "Saving…" : null;

  return (
    <Group title={title} description={description}>
      {summary.differ && !draft && (
        <Row label={<span className="text-ink-soft">Your mates have different settings. A change here applies to all of them.</span>} />
      )}
      <Row label="Mates reach out" hint="For things your mates bring up on their own. Answers to what you ask always arrive.">
        <Select label="Mates reach out" value={shown.mode} options={MODE_OPTIONS} onChange={(mode) => void change({ mode })} />
      </Row>
      <Row label="Quiet hours" hint={quietText(shown)}>
        <Switch label="Quiet hours" on={quiet} onChange={(on) => void change(on ? DEFAULT_QUIET : NO_QUIET)} />
      </Row>
      {quiet && (
        <Row label="Quiet between">
          <div role="group" aria-label="Quiet hours" className="flex items-center gap-1.5 tabular-nums">
            <Select label="Quiet from" value={shown.quietStart} options={quarterHours(shown.quietStart).filter((option) => option.value !== shown.quietEnd)} onChange={(quietStart) => void change({ quietStart })} />
            <span className="text-sm text-ink-soft">to</span>
            <Select label="Quiet until" value={shown.quietEnd} options={quarterHours(shown.quietEnd).filter((option) => option.value !== shown.quietStart)} onChange={(quietEnd) => void change({ quietEnd })} />
          </div>
        </Row>
      )}
      {status && <Row label={<span className="text-xs text-ink-soft">{status}</span>} />}
    </Group>
  );
}
