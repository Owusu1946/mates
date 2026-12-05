import { SVG } from "@mhaadi/svg/react-native";
import { iconSource, type IconData } from "@muse-clone/client-core/svg";

/** Native icons share BetterSVG's source parsing and colour overrides with the web apps. */
export function HugeiconsIcon({
  icon,
  size = 24,
  color = "#000",
  strokeWidth = 1.5,
}: {
  icon: IconData;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <SVG
      src={iconSource(icon)}
      size={size}
      color={color}
      strokeWidth={strokeWidth}
      accessible={false}
    />
  );
}
