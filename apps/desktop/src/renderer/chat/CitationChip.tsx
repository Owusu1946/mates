import { use, type MouseEvent, type ReactNode } from "react";
import { Icon } from "../components/ui/Icon.tsx";
import { Tooltip } from "../components/ui/Tooltip.tsx";
import type { Source } from "../data/sampleCrew.ts";
import { localAppPort } from "./appLink.logic.ts";
import { Favicon } from "./Favicon.tsx";
import { OpenPageContext } from "./openPage.ts";

export function useOpenInPanel(href: string | undefined) {
  const openPage = use(OpenPageContext);
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (!openPage || !href || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openPage(href);
  };
}

const shortDomain = (domain: string) => domain.replace(/^www\./, "");

export function CitationChip({ source, href }: { source: Source; href: string }) {
  const open = useOpenInPanel(href);
  return (
    <Tooltip
      side="top"
      content={
        <span className="flex flex-col gap-0.5">
          <span className="line-clamp-2 font-medium">{source.title}</span>
          <span className="text-ink-soft">
            {shortDomain(source.domain)}
            {source.published ? ` · ${source.published}` : ""}
          </span>
        </span>
      }
    >
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        onClick={open}
        className="mx-0.5 inline-flex h-5 max-w-44 items-center gap-1 rounded-full bg-hover-fill px-1.5 align-[-0.25em] text-xs font-medium text-ink-soft no-underline transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <Favicon domain={source.domain} src={source.favicon} size={12} />
        <span className="truncate">{shortDomain(source.domain)}</span>
      </a>
    </Tooltip>
  );
}

export function ExternalLink({ href, children }: { href: string | undefined; children: ReactNode }) {
  // An app on this computer opens in the preview panel (main/code/AppPreview.ts): it reads as the app.
  const port = localAppPort(href);
  if (port)
    return (
      <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full bg-soft px-1.5 py-px align-baseline text-xs font-medium text-ink no-underline transition-colors hover:bg-hover-fill">
        <Icon name="play" size={11} className="text-brand" />
        Open the app
        <span className="font-mono font-normal text-ink-soft">:{port}</span>
      </a>
    );
  let host = "";
  try {
    const url = new URL(href ?? "");
    if (url.protocol === "https:" || url.protocol === "http:") host = url.hostname;
  } catch {
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-brand underline underline-offset-2 hover:opacity-80">
      {host && <Favicon domain={host} size={13} className="me-1 align-[-0.15em]" />}
      {children}
    </a>
  );
}
