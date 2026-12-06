import { useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Switch } from "../components/ui/Switch.tsx";
import { useAppList } from "../remote/apps.ts";
import { usePermissions, useRemovePermission } from "../remote/permissions.ts";
import { grantAppName, grantTitle, grantUsed, grantVerb, type Grant } from "./permissions.logic.ts";
import { setPreference, usePreferences } from "./preferences.ts";
import { Group, Row, Select, SettingsPage } from "./SettingsParts.tsx";

const BRIEF_TIMES = ["6:00", "6:30", "7:00", "7:30", "8:00", "8:30", "9:00"].map((time) => ({ value: time, label: time }));

/**
 * What your mates notice and may do without asking, and your morning brief, as the phone's
 * Settings has them (morning brief, what I've noticed, permissions). Memory has its own page.
 */
export function MatesSettings() {
  const { noticed, brief } = usePreferences();
  return (
    <SettingsPage title="Mates" description="Your morning brief, what your mates pick up, and what they may do without asking.">
      <Group title="Morning brief" description="Your day in one message: calendar, email, the light schedule, commute and bills.">
        <Row label="Send my morning brief">
          <Switch label="Morning brief" on={brief.on} onChange={(on) => setPreference("brief", { on })} />
        </Row>
        {brief.on && (
          <>
            <Row label="Time">
              <Select label="Time" value={brief.time} options={BRIEF_TIMES} onChange={(time) => setPreference("brief", { time })} />
            </Row>
            <Row label="On weekends too">
              <Switch label="On weekends" on={brief.weekends} onChange={(weekends) => setPreference("brief", { weekends })} />
            </Row>
          </>
        )}
      </Group>

      <Group title="What your mates notice" description="Habits they pick up, so they can offer to handle them.">
        <Row label="Learn my habits" hint="Like a weekly call or a regular order">
          <Switch label="Learn my habits" on={noticed.habits} onChange={(habits) => setPreference("noticed", { habits })} />
        </Row>
        <Row label="Learn from my apps" hint="Patterns in your email and calendar">
          <Switch label="Learn from my apps" on={noticed.apps} onChange={(apps) => setPreference("noticed", { apps })} />
        </Row>
        <Row label="Meeting prep" hint="A short brief before meetings">
          <Switch label="Meeting prep" on={noticed.meetingPrep} onChange={(meetingPrep) => setPreference("noticed", { meetingPrep })} />
        </Row>
      </Group>

      <AllowedWithoutAsking />
    </SettingsPage>
  );
}

/** What you've always allowed, from the API, each removable (the phone's Permissions screen). */
function AllowedWithoutAsking() {
  const { grants, loading, error, retry } = usePermissions();
  // Names for the apps the grants are for: the connected apps, as the phone does.
  const { apps } = useAppList("", true);
  const remove = useRemovePermission();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const appName = (grant: Grant) => grantAppName(grant.toolkit, apps.find((app) => app.slug === grant.toolkit)?.name);
  const confirm = async (grant: Grant) => {
    setRemoving(grant.id);
    setFailed(null);
    try {
      await remove(grant.id);
      setConfirming(null);
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : "Couldn’t remove that. Try again.");
    } finally {
      setRemoving(null);
    }
  };
  const now = Date.now();
  return (
    <Group title="Allowed without asking" description="Your mates always ask before spending money or deleting something for good, and before reaching anyone while you’re away. What you’ve always allowed is here.">
      {loading ? (
        <Row label="Loading…" />
      ) : error ? (
        <Row label="Couldn’t load permissions." hint={error}>
          <Button size="xs" variant="ghost" onClick={retry}>
            Try again
          </Button>
        </Row>
      ) : !grants?.length ? (
        <Row label="Nothing allowed yet" hint="When a mate asks first, choose Always allow and it shows up here." />
      ) : (
        grants.map((grant) => (
          <Row
            key={grant.id}
            label={grantVerb(grant)}
            hint={
              confirming === grant.id
                ? (failed ?? `${grantTitle(grant, appName(grant))}. Your mates will ask again next time.`)
                : `${grant.target ? `${grant.target} · ` : ""}${appName(grant)} · ${grantUsed(grant.lastUsedAt, now)}`
            }
          >
            {confirming === grant.id ? (
              <>
                <Button size="xs" variant="ghost" onClick={() => { setConfirming(null); setFailed(null); }}>
                  Keep
                </Button>
                <Button size="xs" variant="outline" className="text-danger-ink" loading={removing === grant.id} onClick={() => void confirm(grant)}>
                  Remove
                </Button>
              </>
            ) : (
              <Button size="xs" variant="ghost" aria-label={`Remove: ${grantTitle(grant, appName(grant))}`} onClick={() => { setConfirming(grant.id); setFailed(null); }}>
                Remove
              </Button>
            )}
          </Row>
        ))
      )}
    </Group>
  );
}
