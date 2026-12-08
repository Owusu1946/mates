import { visibleMentionText } from "@expojet/api-contract/chat-mentions";
import { memo } from "react";
import Markdown, { type Components, type Options } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import type { Source } from "../data/sampleCrew.ts";
import { citationFor, linkCitations } from "./citations.logic.ts";
import { CitationChip, ExternalLink } from "./CitationChip.tsx";
import { splitBlocks } from "./markdownBlocks.logic.ts";

const COMPONENTS: Components = {
  p: ({ node: _, ...props }) => <p className="leading-relaxed" {...props} />,
  ul: ({ node: _, ...props }) => <ul className="list-disc space-y-1 ps-5" {...props} />,
  ol: ({ node: _, ...props }) => <ol className="list-decimal space-y-1 ps-5" {...props} />,
  li: ({ node: _, ...props }) => <li className="leading-relaxed ps-0.5" {...props} />,
  h1: ({ node: _, ...props }) => <h3 className="text-base font-semibold" {...props} />,
  h2: ({ node: _, ...props }) => <h3 className="text-base font-semibold" {...props} />,
  h3: ({ node: _, ...props }) => <h4 className="font-semibold" {...props} />,
  blockquote: ({ node: _, ...props }) => <blockquote className="border-s-2 border-line ps-3 text-ink-soft" {...props} />,
  hr: () => <hr className="border-line" />,
  pre: ({ node: _, ...props }) => <pre className="overflow-x-auto rounded-xl border border-line bg-raised p-3 text-sm leading-relaxed [&_code]:bg-transparent [&_code]:p-0" {...props} />,
  code: ({ node: _, ...props }) => <code className="rounded-md bg-hover-fill px-1 py-0.5 font-mono text-[0.9em]" {...props} />,
  table: ({ node: _, ...props }) => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm" {...props} />
    </div>
  ),
  th: ({ node: _, ...props }) => <th className="border-b border-line px-2 py-1.5 text-start font-semibold" {...props} />,
  td: ({ node: _, ...props }) => <td className="border-b border-line/60 px-2 py-1.5 align-top" {...props} />,
};

const componentsBySources = new Map<string, Components>();
function componentsFor(sources: readonly Source[]): Components {
  const key = sources.map((source) => `${source.id}=${source.url}`).join("|");
  let components = componentsBySources.get(key);
  if (!components) {
    if (componentsBySources.size > 200) componentsBySources.clear();
    components = {
      ...COMPONENTS,
      a: ({ node: _, href, children }) => {
        const source = citationFor(href, sources);
        return source && href ? <CitationChip source={source} href={href} /> : <ExternalLink href={href}>{children}</ExternalLink>;
      },
    };
    componentsBySources.set(key, components);
  }
  return components;
}

const Block = memo(function Block({ text, components, plugins }: { text: string; components: Components; plugins: NonNullable<Options["remarkPlugins"]> }) {
  return (
    <Markdown remarkPlugins={plugins} components={components}>
      {text}
    </Markdown>
  );
});

const NO_SOURCES: Source[] = [];
const REPLY_PLUGINS: NonNullable<Options["remarkPlugins"]> = [remarkGfm];
const SENT_PLUGINS: NonNullable<Options["remarkPlugins"]> = [remarkGfm, remarkBreaks];

export function MarkdownText({ text, sources = NO_SOURCES, breaks = false }: { text: string; sources?: readonly Source[]; breaks?: boolean }) {
  const components = componentsFor(sources);
  const plugins = breaks ? SENT_PLUGINS : REPLY_PLUGINS;
  const blocks = splitBlocks(visibleMentionText(linkCitations(text, sources)));
  return (
    <div className="flex flex-col gap-3 wrap-anywhere select-text">
      {blocks.map((block, index) => (
        <Block key={index} text={block} components={components} plugins={plugins} />
      ))}
    </div>
  );
}
