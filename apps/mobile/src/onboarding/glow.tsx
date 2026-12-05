import { SVG } from "@mhaadi/svg/react-native";
import { escapeSvgAttribute } from "@muse-clone/client-core/svg";
import { useId } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

/** A soft colour bloom that fades to nothing at its edges; sits behind a hero. */
export function Glow({ color, size, opacity = 0.55, style,
}: { color: string; size: number; opacity?: number; style?: StyleProp<ViewStyle>;
}) {
  const id = `glow${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <View pointerEvents="none" style={[{ position: "absolute", width: size, height: size }, style]}>
      <SVG
        src={`<svg><defs><radialGradient id="${escapeSvgAttribute(id)}" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${escapeSvgAttribute(color)}" stop-opacity="${escapeSvgAttribute(opacity)}"></stop><stop offset="0.45" stop-color="${escapeSvgAttribute(color)}" stop-opacity="${escapeSvgAttribute(opacity * 0.35)}"></stop><stop offset="1" stop-color="${escapeSvgAttribute(color)}" stop-opacity="${escapeSvgAttribute(0)}"></stop></radialGradient></defs><rect width="100%" height="100%" fill="${escapeSvgAttribute(`url(#${id})`)}"></rect></svg>`}
        width="100%" height="100%" style={StyleSheet.absoluteFill}
        accessible={false}
      />
    </View>
  );
}
