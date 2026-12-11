import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Dialog } from "../components/ui/Dialog.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { TextField } from "../components/ui/TextField.tsx";
import { cn } from "../lib/utils.ts";
import { timeAgo } from "../places/places.logic.ts";
import type { NameAnswer, Site, SiteResult, useSite } from "../remote/codeSite.ts";
import { addressOf, publishLine, typedName } from "./site.logic.ts";

/**
 * A cloud project's site: the first time, choosing the name it lives at (`<name>.askorin.app`),
 * checked as you type; after that, the site itself, with its address to share, updates to
 * publish, your own domain, its history, and taking it down.
 */

const DOMAIN = "askorin.app";
type SiteApi = ReturnType<typeof useSite>;

export function SiteDialog({ open, onOpenChange, projectName, site }: { open: boolean; onOpenChange: (open: boolean) => void; projectName: string; site: SiteApi }) {
  const current = site.data?.site ?? null;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={current ? "Your site" : "Name your site"}
      description={current ? undefined : `Pick the address ${projectName} goes live at. Anyone with the link can see it.`}
      className="w-[min(32rem,calc(100vw-2.5rem))]"
    >
      {current ? <SitePanel site={current} api={site} /> : <NameStep api={site} />}
    </Dialog>
  );
}

function NameStep({ api }: { api: SiteApi }) {
  const [name, setName] = useState(api.data?.suggestions[0] ?? "");
  const [check, setCheck] = useState<NameAnswer | null>(null);
  const [problem, setProblem] = useState<{ error: string; suggestions: string[] } | null>(null);
  const [publishing, setPublishing] = useState(false);

  // Checked a moment after you stop typing, so each key doesn't ask.
  useEffect(() => {
    setCheck(null);
    setProblem(null);
    if (!name) return;
    const stop = new AbortController();
    const timer = setTimeout(() => void api.checkName(name, stop.signal).then(setCheck, () => undefined), 300);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [api.checkName, name]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name || publishing) return;
    setPublishing(true);
    const result = await api.publish(name);
    setPublishing(false);
    if ("error" in result) setProblem(result);
  };

  const taken = problem ?? (check && !check.available ? check : null);
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <TextField label="Address" value={name} onChange={(event) => setName(typedName(event.target.value))} placeholder="bakery" autoFocus spellCheck={false} error={taken?.error ?? null} />
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-ink-soft">
          <span className="truncate font-mono">
            {name || "name"}.{DOMAIN}
          </span>
          {check?.available && (
            <span className="flex shrink-0 items-center gap-0.5 text-ok-ink">
              <Icon name="check" size={12} />
              Available
            </span>
          )}
        </p>
      </div>
      {taken && taken.suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-ink-soft">Try</span>
          {taken.suggestions.map((suggestion) => (
            <Button key={suggestion} size="xs" variant="secondary" onClick={() => setName(suggestion)}>
              {suggestion}
            </Button>
          ))}
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" size="sm" icon="globe" loading={publishing} disabled={!check?.available}>
          Publish
        </Button>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-line pt-4">
      <h3 className="text-xs font-medium text-ink-soft">{title}</h3>
      {children}
    </section>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost-muted"
      size="icon-xs"
      icon={copied ? "check" : "copy"}
      aria-label={label}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1_500);
        })
      }
    />
  );
}

function SitePanel({ site, api }: { site: Site; api: SiteApi }) {
  const [busy, setBusy] = useState<"publish" | "domain" | "rename" | "unpublish" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (what: NonNullable<typeof busy>, action: () => Promise<SiteResult>) => {
    setBusy(what);
    setProblem(null);
    const result = await action();
    setBusy(null);
    if ("error" in result) setProblem(result.error);
    return result;
  };

  const live = site.status === "live";
  const down = site.status === "unpublished";
  const address = addressOf(site.domain?.status === "live" ? `https://${site.domain.name}` : site.url);
  const publishes = api.data?.publishes ?? [];
  const now = Date.now();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex min-w-0 items-center gap-1">
          {live ? (
            <a href={`https://${address}`} target="_blank" rel="noreferrer" className="truncate font-mono text-sm text-brand hover:underline">
              {address}
            </a>
          ) : (
            <span className="truncate font-mono text-sm text-ink-soft">{address}</span>
          )}
          {live && <CopyButton text={`https://${address}`} label="Copy the link" />}
        </div>
        <SiteStatus site={site} now={now} />
      </div>

      {(site.behind || down || (site.status === "failed" && !site.publishedAt)) && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-soft px-3 py-2">
          <p className="text-xs text-ink-soft">{down ? "It’s down. Publishing brings it back at the same address." : site.behind ? "The project changed since it was published." : "Fix what stopped it, then try again."}</p>
          <Button size="sm" icon="globe" loading={busy === "publish"} onClick={() => void run("publish", () => api.publish())}>
            {down || !site.publishedAt ? "Publish" : "Publish update"}
          </Button>
        </div>
      )}
      {problem && <p className="text-xs text-danger-ink" role="alert">{problem}</p>}

      {!down && <DomainSection site={site} busy={busy === "domain"} onAdd={(domain) => run("domain", () => api.setDomain(domain))} onRemove={() => void run("domain", () => api.removeDomain())} />}

      {publishes.length > 0 && (
        <Section title="History">
          <ul className="flex flex-col gap-1">
            {publishes.map((publish) => (
              <li key={publish.id} className="flex items-center gap-2 text-xs">
                <Icon name={publish.status === "live" ? "check" : publish.status === "failed" ? "alert" : "clock"} size={12} className={cn(publish.status === "live" ? "text-ok-ink" : publish.status === "failed" ? "text-danger-ink" : "text-ink-soft")} />
                <span className="text-ink">{publishLine(publish, (at) => timeAgo(at, now))}</span>
                {publish.error && <span className="truncate text-ink-soft" title={publish.error}>{publish.error}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Name and address">
        <Rename site={site} busy={busy === "rename"} onRename={(name) => run("rename", () => api.rename(name))} />
        {!down && <Unpublish address={addressOf(site.url)} busy={busy === "unpublish"} onUnpublish={() => void run("unpublish", () => api.unpublish())} />}
      </Section>
    </div>
  );
}

function SiteStatus({ site, now }: { site: Site; now: number }) {
  if (site.status === "publishing") return <p className="shimmer text-xs">Building and putting it live. This takes a minute or two.</p>;
  if (site.status === "unpublished") return <p className="text-xs text-ink-soft">Not published</p>;
  if (site.status === "failed") return <p className="text-xs text-danger-ink">{site.error ?? "It didn’t go live."}</p>;
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      <p className="flex items-center gap-1 text-ok-ink">
        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
        Live{site.publishedAt ? <span className="text-ink-soft"> · published {timeAgo(new Date(site.publishedAt).getTime(), now)}</span> : null}
      </p>
      {site.error && <p className="text-danger-ink">The last update didn’t go live: {site.error}</p>}
    </div>
  );
}

function DomainSection({ site, busy, onAdd, onRemove }: { site: Site; busy: boolean; onAdd: (domain: string) => Promise<SiteResult>; onRemove: () => void }) {
  const [domain, setDomain] = useState("");
  const domainState = site.domain;
  if (!domainState) {
    const add = async (event: FormEvent) => {
      event.preventDefault();
      if (domain.trim() && "site" in (await onAdd(domain.trim()))) setDomain("");
    };
    return (
      <Section title="Your own domain">
        <form onSubmit={(event) => void add(event)} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <TextField label="Domain" srOnlyLabel value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="bakerygh.com" spellCheck={false} disabled={site.status !== "live"} />
          </div>
          <Button type="submit" size="lg" variant="secondary" loading={busy} disabled={!domain.trim() || site.status !== "live"}>
            Add
          </Button>
        </form>
        {site.status !== "live" && <p className="text-xs text-ink-soft">Once the site is live, you can put it at a domain you own.</p>}
      </Section>
    );
  }
  return (
    <Section title="Your own domain">
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="truncate font-mono">{domainState.name}</span>
          <span className={cn("shrink-0 text-xs", domainState.status === "live" ? "text-ok-ink" : "text-caution-ink")}>{domainState.status === "live" ? "Live" : "Waiting for DNS"}</span>
        </p>
        <Button size="xs" variant="ghost-muted" loading={busy} onClick={onRemove}>
          Remove
        </Button>
      </div>
      {domainState.status === "waiting" && (
        <>
          <p className="text-xs text-ink-soft">Add these records where you bought the domain (Namecheap, GoDaddy…), under its DNS settings. It goes live by itself once they’re found, usually within an hour.</p>
          {domainState.records.length > 0 && (
            <table className="w-full table-fixed text-left text-xs">
              <thead className="text-ink-soft">
                <tr>
                  <th className="w-16 py-1 font-medium">Type</th>
                  <th className="w-24 py-1 font-medium">Host</th>
                  <th className="py-1 font-medium">Value</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {domainState.records.map((record) => (
                  <tr key={`${record.type}:${record.host}:${record.value}`} className="border-t border-line">
                    <td className="py-1.5">{record.type}</td>
                    <td className="truncate py-1.5">{record.host}</td>
                    <td className="py-1.5">
                      <span className="flex min-w-0 items-center gap-1">
                        <span className="truncate" title={record.value}>{record.value}</span>
                        <CopyButton text={record.value} label={`Copy the ${record.type} value`} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Section>
  );
}

function Rename({ site, busy, onRename }: { site: Site; busy: boolean; onRename: (name: string) => Promise<SiteResult> }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(site.name);
  if (!editing) {
    return (
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="truncate font-mono text-ink-soft">
          {site.name}.{DOMAIN}
        </span>
        <Button size="xs" variant="ghost-muted" icon="edit" disabled={site.status === "publishing"} onClick={() => setEditing(true)}>
          Change name
        </Button>
      </div>
    );
  }
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if ("site" in (await onRename(name))) setEditing(false);
  };
  return (
    <form onSubmit={(event) => void save(event)} className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <TextField label="New name" srOnlyLabel value={name} onChange={(event) => setName(typedName(event.target.value))} autoFocus spellCheck={false} hint={`${name || "name"}.${DOMAIN}. The old address stops working.`} />
      </div>
      <Button size="lg" variant="ghost" onClick={() => setEditing(false)}>
        Cancel
      </Button>
      <Button type="submit" size="lg" loading={busy} disabled={!name || name === site.name}>
        Save
      </Button>
    </form>
  );
}

function Unpublish({ address, busy, onUnpublish }: { address: string; busy: boolean; onUnpublish: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <div>
        <Button size="xs" variant="ghost-muted" className="text-danger-ink hover:text-danger-ink" onClick={() => setAsking(true)}>
          Take the site down
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-soft px-3 py-2">
      <p className="text-xs text-ink">{address} stops working for everyone. You can publish it again later.</p>
      <div className="flex shrink-0 gap-1">
        <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
          Keep it
        </Button>
        <Button size="sm" loading={busy} onClick={onUnpublish}>
          Take it down
        </Button>
      </div>
    </div>
  );
}
