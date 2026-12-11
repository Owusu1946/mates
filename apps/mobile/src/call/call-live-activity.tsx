import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets";
import { Button, HStack, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel, activityBackgroundTint, aspectRatio, background, buttonStyle, contentTransition,
  font, foregroundStyle, frame, lineLimit, monospacedDigit, multilineTextAlignment,
  padding, resizable, shapes, widgetAccentedRenderingMode,
} from "@expo/ui/swift-ui/modifiers";

export type CallActivityMate = {
  id: string;
  name: string;
  shape?: string;
};

export type CallLiveActivityProps = {
  callId: string;
  leadId: string;
  mates: CallActivityMate[];
  speakerId: string | null;
  startedAtMs: number;
  isMuted: boolean;
  speakerOn: boolean;
  reconnecting: boolean;
  isDark: boolean;
};

function CallLiveActivityView(props: CallLiveActivityProps, environment: LiveActivityEnvironment) {
  "widget";

  const mates = props.mates.slice(0, 4);
  const lead = mates.find((mate) => mate.id === props.leadId) ?? mates[0];
  const reconnecting = props.reconnecting || environment.isStale === true;
  const speaker = reconnecting ? undefined : mates.find((mate) => mate.id === props.speakerId);
  const dimmed = environment.isLuminanceReduced === true;
  const dark = props.isDark || dimmed;

  const ink       = dark ? "#FAFAFA" : "#18181B";
  const secondary = dark ? "#A1A1AA" : "#71717A";
  const accent    = dark ? "#E5A36F" : "#AD5A28";
  const islandAccent = "#E5A36F";
  const mutedRed  = "#EE9C8C";
  const title = lead
    ? `${lead.name}${mates.length > 1 ? ` + ${mates.length - 1}` : ""}`
    : "Your call";
  const status = reconnecting
    ? "Reconnecting\u2026"
    : props.isMuted
      ? "Muted"
      : speaker
        ? `${speaker.name} is speaking`
        : "In call";
  const statusSymbol = reconnecting
    ? "arrow.trianglehead.2.clockwise.rotate.90"
    : props.isMuted
      ? "mic.slash.fill"
      : speaker
        ? "waveform"
        : "waveform.circle";
  const shapeAssets: Record<string, string> = {
    hexagon: "MateShape_hexagon", circle: "MateShape_circle", triangle: "MateShape_triangle",
    oval: "MateShape_oval", squircle: "MateShape_squircle", pill: "MateShape_pill",
    cloud: "MateShape_cloud", teardrop: "MateShape_teardrop", pebble: "MateShape_pebble", star: "MateShape_star",
  };
  const portraitAsset = shapeAssets[lead?.shape ?? "hexagon"] ?? "MateShape_hexagon";
  const statusColor = reconnecting ? secondary : props.isMuted ? (dark ? mutedRed : "#B44939") : accent;
  const timer = new Date(props.startedAtMs);


  const portrait = (size: number) => {
    return (
      <Image assetName={portraitAsset} modifiers={[
        resizable(), aspectRatio({ contentMode: "fit" }), frame({ width: size, height: size }),
        widgetAccentedRenderingMode("fullColor"),
        contentTransition("opacity"),
        accessibilityLabel(`${lead?.name ?? "Mate"} avatar`),
      ]} />
    );
  };

  const clock = (size: number, color: string, width: number, leading = false) => (
    <Text timerInterval={{ lower: timer, upper: new Date(timer.getTime() + 8 * 60 * 60 * 1000) }} countsDown={false} modifiers={[
      font({ size, weight: "semibold", design: "rounded" }),
      monospacedDigit(),
      foregroundStyle(color),
      multilineTextAlignment(leading ? "leading" : "trailing"),
      frame({ width, alignment: leading ? "leading" : "trailing" }),
      contentTransition("numericText", { countsDown: false }),
    ]} />
  );

  const controls = () => (
    <HStack spacing={10}>
      <Button target={`speaker:${props.callId}`} modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(props.speakerOn ? "Turn speaker off" : "Turn speaker on"),
      ]}>
        <Image systemName={props.speakerOn ? "speaker.wave.2.fill" : "speaker.fill"} size={21}
          color={props.speakerOn ? "#18181B" : "#FFFFFF"}
          modifiers={[frame({ width: 46, height: 46 }), background(props.speakerOn ? "#FFFFFF" : "#FFFFFF26", shapes.circle())]} />
      </Button>
      <Button target={`end:${props.callId}`} role="destructive" modifiers={[
        buttonStyle("plain"), accessibilityLabel("End call"),
      ]}>
        <Image systemName="phone.down.fill" size={23} color="#FFFFFF"
          modifiers={[frame({ width: 46, height: 46 }), background("#FF3B30", shapes.circle())]} />
      </Button>
    </HStack>
  );


  return {
    banner: (
      <HStack spacing={12} modifiers={[
        activityBackgroundTint("#17171766"),
        padding({ horizontal: 16, vertical: 16 }),
      ]}>
        {portrait(44)}
        <VStack alignment="leading" spacing={3} modifiers={[frame({ minWidth: 0, alignment: "leading" })]}>
          <Text modifiers={[font({ size: 17, weight: "semibold" }), foregroundStyle("#FFFFFF"), lineLimit(1)]}>{title}</Text>
          {clock(14, "#FFFFFFCC", 68, true)}
          {reconnecting && <Text modifiers={[font({ size: 10 }), foregroundStyle("#FFFFFFCC"), lineLimit(1)]}>Reconnecting…</Text>}
        </VStack>
        <Spacer minLength={0} />
        {controls()}
      </HStack>
    ),

    bannerSmall: (
      <HStack spacing={10}>
        {portrait(32)}
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[
            font({ size: 14, weight: "semibold", design: "rounded" }),
            foregroundStyle(ink),
            lineLimit(1),
          ]}>{title}</Text>
          <HStack spacing={4}>
            <Image systemName={statusSymbol} size={9} color={statusColor}
              modifiers={[contentTransition("opacity")]} />
            <Text modifiers={[
              font({ size: 11, weight: "medium" }),
              foregroundStyle(secondary),
              lineLimit(1),
              contentTransition("opacity"),
            ]}>{status}</Text>
          </HStack>
        </VStack>
        <Spacer minLength={0} />
        {clock(14, accent, 60)}
      </HStack>
    ),

    compactLeading: portrait(24),
    compactTrailing: clock(11, islandAccent, 44),

    minimal: portrait(22),

    expandedBottom: (
      <HStack spacing={10} modifiers={[padding({ horizontal: 6, top: 6, bottom: 8 })]}>
        {portrait(40)}
        <VStack alignment="leading" spacing={3}>
          <Text modifiers={[
            font({ size: 17, weight: "semibold" }),
            foregroundStyle("#FAFAFA"),
            lineLimit(1),
          ]}>{title}</Text>
          {clock(13, islandAccent, 60, true)}
          {reconnecting && <Text modifiers={[font({ size: 10 }), foregroundStyle("#A1A1AA"), lineLimit(1)]}>Reconnecting…</Text>}
        </VStack>
        <Spacer minLength={0} />
        {controls()}
      </HStack>
    ),
  };
}

export default createLiveActivity("MatesCallActivity", CallLiveActivityView);
