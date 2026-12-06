import { useUser } from "@clerk/electron/react";
import { useAuth } from "../auth/account.ts";
import { apiFetch } from "../lib/api.ts";
import { useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { useRemoveDevice, useSignedInDevices } from "../remote/devices.ts";
import { usePcLinkStatus } from "../remote/pc.ts";
import { deviceRows, type DeviceRow } from "./devices.logic.ts";
import { Group, Row, SettingsPage } from "./SettingsParts.tsx";

/** You: your name and email, the devices you're signed in on, signing out, and deleting your account. */
export function AccountSettings({ you, onSignOut }: { you: string; onSignOut: () => void }) {
  const { user } = useUser();
  const { getToken } = useAuth();
  const [removing, setRemoving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // As the phone does: the account goes on the server first (DELETE /v1/account), then the
  // session, which no longer exists, is cleared. A failure leaves you signed in and says so.
  const deleteAccount = async () => {
    setRemoving(true);
    setDeleteError(null);
    const response = await apiFetch(() => getToken(), "/v1/account", { method: "DELETE" }).catch(() => null);
    if (!response?.ok) {
      setRemoving(false);
      setDeleteError("Couldn’t delete your account. Nothing was removed. Try again.");
      return;
    }
    onSignOut();
  };
  const [deleting, setDeleting] = useState(false);
  return (
    <SettingsPage title="Account" description="Who you are on Mates, and where you're signed in.">
      <Group>
        <Row label={you} hint={user?.primaryEmailAddress?.emailAddress}>
          <span className="flex size-9 items-center justify-center rounded-full bg-brand text-sm font-semibold text-brand-ink">{you.charAt(0).toUpperCase()}</span>
        </Row>
      </Group>

      <Devices />

      <Group>
        <Row label="Sign out" hint="Your mates keep working; sign back in any time.">
          <Button size="sm" variant="outline" onClick={onSignOut}>
            Sign out
          </Button>
        </Row>
        <Row label="Delete account" hint={deleting ? "This deletes your mates, chats and memories for good. It can't be undone." : "Everything goes: your mates, chats and memories."}>
          {deleting ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setDeleting(false)}>
                Keep it
              </Button>
              <Button size="sm" variant="outline" className="text-danger-ink" disabled={removing} onClick={() => void deleteAccount()}>
                {removing ? "Deleting…" : "Delete"}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" className="text-danger-ink" onClick={() => setDeleting(true)}>
              Delete…
            </Button>
          )}
        </Row>
        {deleteError && <p className="px-1 text-sm text-danger-ink">{deleteError}</p>}
      </Group>
    </SettingsPage>
  );
}

const REMOVE = {
  phone: { action: "Sign out", confirm: "Stop sending notifications to this phone? Turn them back on in Mates on the phone." },
  computer: { action: "Unlink", confirm: "Unlink this computer from your mates? It links again while you’re signed in to Mates there." },
} as const;

/** Where you're signed in, from the API: this computer, your other computers and your phones. */
function Devices() {
  const { devices, loading, error, retry } = useSignedInDevices();
  const link = usePcLinkStatus();
  const remove = useRemoveDevice();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const rows = devices ? deviceRows(devices, link?.deviceId ?? null, Date.now()) : [];
  const confirm = async (device: DeviceRow) => {
    setRemoving(device.key);
    setFailed(null);
    try {
      await remove(device);
      setConfirming(null);
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : "Couldn’t do that. Try again.");
    } finally {
      setRemoving(null);
    }
  };
  return (
    <Group title="Devices" description="Your mates and chats are the same on each.">
      {loading ? (
        <Row label="Loading…" />
      ) : error ? (
        <Row label="Couldn’t load your devices." hint={error}>
          <Button size="xs" variant="ghost" onClick={retry}>
            Try again
          </Button>
        </Row>
      ) : rows.length === 0 ? (
        <Row label="No devices yet" hint="Sign in on your phone to get notifications there." />
      ) : (
        rows.map((device) => (
          <Row
            key={device.key}
            label={
              <span className="flex items-center gap-2">
                <Icon name={device.kind === "phone" ? "phone" : "monitor"} size={15} className="text-ink-soft" />
                {device.name}
              </span>
            }
            hint={confirming === device.key ? (failed ?? REMOVE[device.kind].confirm) : device.detail}
          >
            {device.current ? null : confirming === device.key ? (
              <>
                <Button size="xs" variant="ghost" onClick={() => { setConfirming(null); setFailed(null); }}>
                  Keep
                </Button>
                <Button size="xs" variant="outline" className="text-danger-ink" loading={removing === device.key} onClick={() => void confirm(device)}>
                  {REMOVE[device.kind].action}
                </Button>
              </>
            ) : (
              <Button size="xs" variant="ghost" onClick={() => { setConfirming(device.key); setFailed(null); }}>
                {REMOVE[device.kind].action}
              </Button>
            )}
          </Row>
        ))
      )}
    </Group>
  );
}
