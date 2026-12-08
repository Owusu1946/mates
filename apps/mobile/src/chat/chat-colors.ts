import { useTheme } from "../theme/provider";

const palettes = {
  light: {
    background: "#ffffff",
    foreground: "#18181b",
    muted: "#f4f4f5",
    mutedForeground: "#71717a",
    border: "#e4e4e7",
    composer: "#fafafa",
    primary: "#18181b",
    primaryForeground: "#fafafa",
    destructive: "#dc2626",
    destructiveSurface: "rgba(220, 38, 38, 0.08)",
  },
  dark: {
    background: "#18181b",
    foreground: "#fafafa",
    muted: "#3f3f46",
    mutedForeground: "#a1a1aa",
    border: "rgba(255, 255, 255, 0.1)",
    composer: "#232326",
    primary: "#e4e4e7",
    primaryForeground: "#18181b",
    destructive: "#f87171",
    destructiveSurface: "rgba(248, 113, 113, 0.12)",
  },
};

export function useChatColors() {
  const { isDark } = useTheme();
  return isDark ? palettes.dark : palettes.light;
}

export type ChatPalette = (typeof palettes)["light"];
