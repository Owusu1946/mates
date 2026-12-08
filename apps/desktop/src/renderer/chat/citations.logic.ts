import type { Source } from "../data/sampleCrew.ts";


const CITATION_GROUP = /(?:\[(s\d+)\])+/g;

export function linkCitations(text: string, sources: readonly Source[]): string {
  if (!sources.length || !text.includes("[s")) return text;
  const byId = new Map(sources.map((source) => [source.id, source]));
  return text.replace(CITATION_GROUP, (group, _id: string, offset: number, whole: string) => {
    const ids = [...new Set([...group.matchAll(/\[(s\d+)\]/g)].map((match) => match[1]!))];
    const links = ids.flatMap((id) => {
      const source = byId.get(id);
      return source ? [`[${source.domain}](${source.url})`] : [];
    });
    if (!links.length) return "";
    return `${/\s/.test(whole[offset - 1] ?? " ") ? "" : " "}${links.join(" ")}`;
  });
}

const samePage = (url: string) => url.replace(/#.*$/, "").replace(/\/+$/, "");

export function citationFor(href: string | undefined, sources: readonly Source[]): Source | null {
  if (!href || !sources.length) return null;
  const page = samePage(href);
  return sources.find((source) => samePage(source.url) === page) ?? null;
}

export const sourcesOf = (cards: readonly { type: string; sources?: unknown }[] | undefined): Source[] =>
  (cards ?? []).flatMap((card) => (card.type === "sources" && Array.isArray(card.sources) ? (card.sources as Source[]) : []));
