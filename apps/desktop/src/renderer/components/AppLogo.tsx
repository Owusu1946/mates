import { SVG } from "@mhaadi/svg/react";
import { useState } from "react";
import { cn } from "../lib/utils.ts";
import { logoSrc } from "../settings/apps.logic.ts";
import { MATE_COLORS, MATE_PALETTE } from "../theme/matePalette.ts";
import { platform } from "../platform.ts";
import { Icon, type IconName } from "./ui/Icon.tsx";

function tintOf(slug: string) {
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return MATE_PALETTE[MATE_COLORS[hash % MATE_COLORS.length]!];
}


const BUILT_IN: Record<string, IconName> = { reminder: "bell" };


const failed = new Set<string>();


export function AppLogo({ name, slug, logo, size = 32, className }: { name: string; slug: string; logo?: string; size?: number; className?: string }) {
  const builtIn = BUILT_IN[slug.toLowerCase()] ?? BUILT_IN[name.toLowerCase()];
  const src = builtIn ? null : logoSrc(logo ?? `https://logos.composio.dev/api/${encodeURIComponent(slug)}`, !platform.isDesktop);
  const [broken, setBroken] = useState(() => !src || failed.has(src));
  const box = { width: size, height: size };
  const svg = /logos\.composio\.dev|\.svg(?:\?|$)/i.test(logo ?? "https://logos.composio.dev");
  if (builtIn)
    return (
      <span aria-hidden="true" style={box} className={cn("flex shrink-0 items-center justify-center rounded-[28%] bg-brand text-brand-ink", className)}>
        <Icon name={builtIn} size={Math.round(size * 0.6)} />
      </span>
    );
  if (src && !broken && svg)
    return (
      <SVG
        src={src}
        aria-hidden="true"
        style={{ ...box, padding: Math.round(size * 0.14) }}
        className={cn("shrink-0 rounded-[28%] bg-white object-contain ring-1 ring-line", className)}
        loading={<span style={box} className="shrink-0 animate-pulse rounded-lg bg-soft" />}
        onSvgError={() => {
          failed.add(src);
          setBroken(true);
        }}
      />
    );
  if (src && !broken)
    return (
      <img
        src={src}
        alt=""
        style={{ ...box, padding: Math.round(size * 0.14) }}
        onError={() => {
          failed.add(src);
          setBroken(true);
        }}
        className={cn("shrink-0 rounded-[28%] bg-white object-contain ring-1 ring-line", className)}
      />
    );
  const [light, mid, deep] = tintOf(slug);
  return (
    <span
      aria-hidden="true"
      style={{ ...box, background: `linear-gradient(135deg, ${light}, ${mid} 55%, ${deep})`, fontSize: size * 0.44 }}
      className={cn("flex shrink-0 items-center justify-center rounded-[28%] font-semibold text-white", className)}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
