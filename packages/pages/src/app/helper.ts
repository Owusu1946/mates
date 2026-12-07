export { APP_PROTOCOL_VERSION } from "./protocol.js";
export { APP_HELPER } from "./client.generated.js";

export function appThemeStyle(accent: { light: string; dark: string }): string {
  const vars = (t: { bg: string; ink: string; muted: string; soft: string; line: string; accent: string }) =>
    `--mates-bg:${t.bg};--mates-ink:${t.ink};--mates-muted:${t.muted};--mates-soft:${t.soft};--mates-line:${t.line};--mates-accent:${t.accent}`;
  const light = vars({ bg: "#ffffff", ink: "#37352f", muted: "#787774", soft: "#f7f6f3", line: "#e9e9e7", accent: accent.light });
  const dark = vars({ bg: "#191919", ink: "#d4d4d4", muted: "#9b9b9b", soft: "#202020", line: "#2f2f2f", accent: accent.dark });
  const font = `--mates-font:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--mates-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`;
  return `:root{color-scheme:light;${light};${font}}@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;${dark}}}:root[data-theme=dark]{color-scheme:dark;${dark}}`;
}
