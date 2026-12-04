import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { prettyNumber, useTexting, type TextCode } from "../remote/texting.ts";
import { SettingsPage } from "./SettingsParts.tsx";
import { platform } from "../platform.ts";

/**
 * Text your mates from Messages: link a phone by texting the Mates number a code from it, then your
 * lead mate answers like a friend would (another mate when you name them). On a Mac, Messages can
 * send the code from here.
 */
export function TextingSettings() {
  const [code, setCode] = useState<TextCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const texting = useTexting(code !== null);
  const before = useRef(0);

  // The text arrived: the phone is linked.
  useEffect(() => {
    if (code && texting.links.length > before.current) {
      setCode(null);
      setLinked(true);
    }
    if (!code) before.current = texting.links.length;
  }, [code, texting.links.length]);

  // A code lasts ten minutes.
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setCode(null), code.expiresInSeconds * 1000);
    return () => clearTimeout(timer);
  }, [code]);

  const getCode = async () => {
    setBusy(true);
    setError(null);
    setLinked(false);
    try {
      before.current = texting.links.length;
      setCode(await texting.code());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t get a code. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPage title="Text your mates" description="Text your mates from Messages, like you’d text a friend. Your lead mate answers; start with a name (“Ama, …”) to bring in another. It’s the same conversation as here.">
      {texting.loading ? (
        <div className="h-20 animate-pulse rounded-xl border border-line bg-soft" />
      ) : !texting.available ? (
        <div className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-line py-10 text-center">
          <Icon name="message" size={20} className="text-ink-soft" />
          <p className="text-sm font-medium">Comes with Pro and Max</p>
          <p className="max-w-72 text-xs text-ink-soft">Upgrade your plan to text your mates from Messages.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {code ? (
            <div className="flex animate-fade flex-col items-center gap-2 rounded-xl border border-line px-5 py-6 text-center">
              <p className="text-sm text-ink-soft">From your phone, text</p>
              <p className="font-mono text-2xl font-semibold tracking-wider select-text">LINK {code.code}</p>
              <p className="text-sm text-ink-soft">
                to <span className="font-medium text-ink select-text">{prettyNumber(code.number)}</span>
              </p>
              {platform.os === "darwin" && (
                <Button size="sm" variant="outline" className="mt-2" onClick={() => window.open(code.smsUrl)}>
                  Open Messages on this Mac
                </Button>
              )}
              <p className="mt-2 flex items-center gap-2 text-xs text-ink-soft">
                <span className="size-3 animate-spin rounded-full border-[1.5px] border-ink-soft border-r-transparent" />
                Waiting for your text…
              </p>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <Button size="sm" icon="message" disabled={busy} onClick={() => void getCode()}>
                {texting.links.length ? "Link another phone" : "Link a phone"}
              </Button>
              {linked && <p className="animate-fade text-sm text-ok-ink">Linked. Your mates will text you back there.</p>}
            </div>
          )}
          {error && <p className="text-sm text-danger-ink">{error}</p>}

          {texting.links.length > 0 && (
            <ul className="flex flex-col gap-2">
              {texting.links.map((link) => (
                <li key={link.handle} className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-3">
                  <Icon name="phone" size={16} className="shrink-0 text-ink-soft" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{prettyNumber(link.handle)}</p>
                    {link.optedOut && <p className="text-xs text-ink-soft">Texts stopped. Text your mates again to turn them back on.</p>}
                  </div>
                  <Button size="sm" variant="ghost-muted" onClick={() => void texting.unlink(link.handle).catch((cause) => setError(cause instanceof Error ? cause.message : "Couldn’t unlink."))}>
                    Unlink
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <p className="text-xs text-ink-soft">Approvals and anything that needs the app come as a link that opens it. Text STOP any time to stop texts.</p>
        </div>
      )}
    </SettingsPage>
  );
}
