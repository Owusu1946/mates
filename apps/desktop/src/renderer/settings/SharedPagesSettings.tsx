import { useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Switch } from "../components/ui/Switch.tsx";
import { useSharedPages, type SharedPage } from "../remote/pages.ts";
import { SettingsPage } from "./SettingsParts.tsx";

/**
 * Every page you've shared by link, in one place: open it, turn its link off, and for a live page,
 * whether visitors may ask its mate questions (on your usage) and clearing what visitors added.
 */
export function SharedPagesSettings() {
  const shared = useSharedPages();
  return (
    <SettingsPage title="Shared pages" description="Pages anyone with the link can open. Turn a link off and the page stops showing at once.">
      {shared.loading ? (
        <div className="flex flex-col gap-2">
          {[0, 1].map((at) => (
            <div key={at} className="h-16 animate-pulse rounded-xl border border-line bg-soft" />
          ))}
        </div>
      ) : shared.error ? (
        <p className="text-sm text-danger-ink">{shared.error}</p>
      ) : shared.pages?.length ? (
        <ul className="flex flex-col gap-2">
          {shared.pages.map((page) => (
            <SharedRow key={page.id} page={page} actions={shared} />
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-line py-10 text-center">
          <Icon name="share" size={20} className="text-ink-soft" />
          <p className="text-sm font-medium">Nothing shared</p>
          <p className="max-w-72 text-xs text-ink-soft">Share a page from its card in the chat, and it shows here.</p>
        </div>
      )}
    </SettingsPage>
  );
}

function SharedRow({ page, actions }: { page: SharedPage; actions: ReturnType<typeof useSharedPages> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn’t work.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex flex-col gap-2.5 rounded-xl border border-line px-3.5 py-3">
      <div className="flex items-center gap-3">
        <Icon name={page.format === "app" ? "grid" : "file"} size={16} className="shrink-0 text-ink-soft" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{page.title}</p>
          <a href={page.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-ink-soft hover:text-ink">
            {page.url.replace(/^https?:\/\//, "")}
          </a>
        </div>
        <Button size="xs" variant="outline" className="text-danger-ink" disabled={busy} onClick={() => void run(() => actions.unshare(page.id))}>
          Turn off link
        </Button>
      </div>
      {page.format === "app" && (page.takesQuestions || page.sharesData) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-2.5 text-xs text-ink-soft">
          {page.takesQuestions && (
            <span className="flex items-center gap-2">
              <Switch on={page.visitorAsk} label="Visitors can ask the mate" onChange={(on) => void run(() => actions.setVisitorAsk(page.id, on))} />
              Visitors can ask the mate (on your usage)
            </span>
          )}
          {page.sharesData && (
            <Button size="xs" variant="ghost" disabled={busy} onClick={() => void run(() => actions.clearShared(page.id))}>
              Clear what visitors added
            </Button>
          )}
        </div>
      )}
      {error && <p className="text-xs text-danger-ink">{error}</p>}
    </li>
  );
}
