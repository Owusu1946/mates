/**
 * The glow around your screen while a mate can see it (ScreenGlow.ts): a soft light along the
 * edges in the mate's colour, breathing while the bar's eye is on, brightening for a moment when
 * the screen is captured, then fading. It never covers what you're looking at, takes no clicks,
 * and is left out of the capture itself.
 */

/** "watching": the bar's Keep watching, on even while the bar is hidden. */
export type GlowState = "off" | "armed" | "watching" | "captured";

export const GLOW_STATES: readonly GlowState[] = ["off", "armed", "watching", "captured"];

/** What the bar asks for, checked: a state, a tint and the mate's name, or null when it isn't one. */
export function parseGlow(value: unknown): { state: GlowState; tint: string; name: string } | null {
  if (typeof value !== "object" || value === null) return null;
  const { state, tint, name } = value as Record<string, unknown>;
  if (!GLOW_STATES.includes(state as GlowState)) return null;
  return {
    state: state as GlowState,
    tint: typeof tint === "string" && /^#[0-9a-f]{6}$/i.test(tint) ? tint : "#0a84ff",
    name: typeof name === "string" ? name.replace(/[^\p{L}\p{N} '’.-]/gu, "").slice(0, 40) : "",
  };
}

/** The overlay's page: transparent, all CSS, its state set on <html data-state>. */
export function glowPage(tint: string, name: string, cornerRadius: number): string {
  const label = name ? `${name} can see your screen` : "Your mate can see your screen";
  const watching = name ? `${name} is watching your screen` : "Your mate is watching your screen";
  return `<!doctype html><html data-state="off"><head><meta charset="utf-8"><style>
:root{--tint:${tint};--r:${cornerRadius}px;color-scheme:dark}
html,body{margin:0;height:100%;background:transparent;overflow:hidden;cursor:default;user-select:none}
.edge{position:fixed;inset:0;border-radius:var(--r);pointer-events:none;opacity:0;transition:opacity 320ms cubic-bezier(.2,0,0,1);
box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--tint) 70%,transparent),inset 0 0 22px 3px color-mix(in srgb,var(--tint) 45%,transparent),inset 0 0 96px 12px color-mix(in srgb,var(--tint) 16%,transparent)}
.label{position:fixed;left:50%;bottom:18px;transform:translate(-50%,6px);padding:6px 12px;border-radius:999px;background:rgb(20 20 22/.82);color:#f5f5f7;
font:500 12px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;letter-spacing:-.01em;opacity:0;transition:opacity 260ms cubic-bezier(.2,0,0,1),transform 260ms cubic-bezier(.2,0,0,1);
box-shadow:0 0 0 1px color-mix(in srgb,var(--tint) 45%,transparent),0 6px 20px rgb(0 0 0/.25);white-space:nowrap}
.label i{display:inline-block;width:6px;height:6px;margin-right:7px;border-radius:50%;background:var(--tint);vertical-align:1px}
[data-state=armed] .edge,[data-state=watching] .edge{opacity:1;animation:breathe 2.8s ease-in-out infinite}
[data-state=armed] .label,[data-state=watching] .label{opacity:1;transform:translate(-50%,0)}
.label .w,[data-state=watching] .label .a{display:none}
[data-state=watching] .label .w{display:inline}
[data-state=captured] .edge{opacity:1;animation:flash 900ms cubic-bezier(.2,0,0,1) forwards}
@keyframes breathe{0%,100%{opacity:.7}50%{opacity:1}}
@keyframes flash{0%{opacity:1;filter:brightness(1.9) saturate(1.2)}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.edge{animation:none!important}}
</style></head><body><div class="edge"></div><div class="label"><i></i><span class="a">${label}</span><span class="w">${watching}</span></div></body></html>`;
}
