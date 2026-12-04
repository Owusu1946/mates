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

  // ── Palette ──────────────────────────────────────────────────────────
  const ink       = dark ? "#FAFAFA" : "#18181B";
  const secondary = dark ? "#A1A1AA" : "#71717A";
  const accent    = dark ? "#E5A36F" : "#AD5A28";
  const islandAccent = "#E5A36F";
  const mutedRed  = "#EE9C8C";
  // ── Derived state ────────────────────────────────────────────────────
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
  const islandStatusColor = reconnecting ? "#A1A1AA" : props.isMuted ? mutedRed : islandAccent;
  const timer = new Date(props.startedAtMs);

  // ── Atoms ────────────────────────────────────────────────────────────

  /** Bundled in the WidgetKit extension so both surfaces can load it reliably. */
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

  /** Live timer with numericText content transition. */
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

  /** Status line: SF Symbol + descriptive text. */
  const statusLine = (iconSize: number, textSize: number, textColor: string, icon: typeof statusSymbol = statusSymbol) => (
    <HStack spacing={5}>
      <Image systemName={icon} size={iconSize} color={statusColor}
        modifiers={[contentTransition("opacity")]} />
      <Text modifiers={[
        font({ size: textSize, weight: "medium" }),
        foregroundStyle(textColor),
        lineLimit(1),
        contentTransition("opacity"),
      ]}>{status}</Text>
    </HStack>
  );

  // ── Surfaces ─────────────────────────────────────────────────────────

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

    // Compact layout for Apple Watch and CarPlay.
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

    // ── Dynamic Island ─────────────────────────────────────────────
    //
    // Keep the mascot and duration in separate compact regions so neither is clipped.
    compactLeading: portrait(24),
    compactTrailing: clock(11, islandAccent, 44),

    // Minimal: recognizable shape when another Live Activity takes priority.
    minimal: portrait(22),

    // Expanded: long-press reveals full call details.
    expandedTrailing: (
      <Image systemName={props.speakerOn ? "speaker.wave.2.fill" : "ear"}
        color={islandStatusColor} size={14}
        modifiers={[padding({ trailing: 6, top: 4 }), accessibilityLabel(props.speakerOn ? "Speakerphone" : "Earpiece")]} />
    ),

    expandedBottom: (
      <VStack spacing={10} modifiers={[padding({ horizontal: 6, top: 6, bottom: 4 })]}>
        {/* Hero: avatar + title/status */}
        <HStack spacing={13}>
          {portrait(58)}
          <VStack alignment="leading" spacing={5}>
            <Text modifiers={[
              font({ size: 21, weight: "bold", design: "rounded" }),
              foregroundStyle("#FAFAFA"),
              lineLimit(1),
            ]}>{title}</Text>
            <HStack spacing={5}>
              {statusLine(11, 13, "#A1A1AA")}
            </HStack>
          </VStack>
          <Spacer minLength={0} />
        </HStack>

        {/* Keep the expanded Island controls consistent with the Lock Screen. */}
        <HStack spacing={8}>
          {clock(14, islandAccent, 60, true)}
          <Spacer minLength={2} />
          {controls()}
        </HStack>
      </VStack>
    ),
  };
}

export default createLiveActivity("MatesCallActivity", CallLiveActivityView);
