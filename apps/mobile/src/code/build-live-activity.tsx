import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets";
import { HStack, Image, ProgressView, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel, activityBackgroundTint, contentTransition, font, foregroundStyle, frame,
  lineLimit, padding, progressViewStyle, tint, widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import type { BuildActivityProps } from "@muse-clone/code-core/timeline";

/**
 * A mate building something, on the Lock Screen and in the Dynamic Island: what it's making, what
 * it's doing now, and a ring that fills as it goes. The ring is SwiftUI's
 * `ProgressView(timerInterval:)` in the circular style, which iOS fills by itself, even with the
 * app asleep (Apple: "in widgets, a circular progress view appears as a gauge"). The server moves
 * its interval by push when the run changes (apps/api code-activity.ts); the props come from
 * @muse-clone/code-core/timeline `buildActivity`, so both draw the same thing.
 */
function BuildLiveActivityView(props: BuildActivityProps, environment: LiveActivityEnvironment) {
  "widget";

  const dimmed = environment.isLuminanceReduced === true;
  const stale = environment.isStale === true;
  const accent = props.tone === "done" ? "#30A46C" : props.tone === "failed" ? "#EE6F5B" : props.tone === "stopped" ? "#A1A1AA" : "#E5A36F";
  const symbol = props.tone === "done" ? "checkmark" : props.tone === "waiting" ? "hand.raised.fill" : props.tone === "failed" ? "exclamationmark" : props.tone === "stopped" ? "stop.fill" : "hammer.fill";
  const running = props.tone === "working" && !stale;
  const subtitle = stale && props.tone === "working" ? "Still working…" : props.text;

  const ring = (size: number, symbolSize: number) => (
    <ZStack modifiers={[frame({ width: size, height: size })]}>
      {running ? (
        <ProgressView timerInterval={{ lower: new Date(props.from), upper: new Date(props.to) }} countsDown={false} modifiers={[
          progressViewStyle("circular"), tint(accent), frame({ width: size, height: size }),
        ]} />
      ) : (
        <ProgressView value={props.value} modifiers={[
          progressViewStyle("circular"), tint(accent), frame({ width: size, height: size }),
        ]} />
      )}
      <Image systemName={symbol} size={symbolSize} color={dimmed ? "#FFFFFFB3" : accent} modifiers={[contentTransition("opacity")]} />
    </ZStack>
  );

  const words = (titleSize: number, textSize: number) => (
    <VStack alignment="leading" spacing={3} modifiers={[frame({ minWidth: 0, alignment: "leading" })]}>
      <Text modifiers={[font({ size: titleSize, weight: "semibold" }), foregroundStyle("#FFFFFF"), lineLimit(1)]}>{props.title}</Text>
      <Text modifiers={[font({ size: textSize, weight: "medium" }), foregroundStyle(props.tone === "working" ? "#FFFFFFCC" : accent), lineLimit(1), contentTransition("opacity")]}>{subtitle}</Text>
    </VStack>
  );

  // One widgetURL per view (Apple); the compact and minimal ones open the link the activity started with.
  const open = () => widgetURL(props.url);
  const label = accessibilityLabel(`${props.title}. ${subtitle}`);

  return {
    banner: (
      <HStack spacing={14} modifiers={[activityBackgroundTint("#17171766"), padding({ horizontal: 16, vertical: 16 }), open(), label]}>
        {ring(46, 17)}
        {words(17, 14)}
        <Spacer minLength={0} />
      </HStack>
    ),
    bannerSmall: (
      <HStack spacing={10} modifiers={[open(), label]}>
        {ring(30, 12)}
        {words(14, 11)}
        <Spacer minLength={0} />
      </HStack>
    ),
    compactLeading: <Image systemName={symbol} size={14} color={accent} modifiers={[contentTransition("opacity")]} />,
    compactTrailing: ring(20, 8),
    minimal: ring(20, 8),
    expandedLeading: <ZStack modifiers={[padding({ leading: 6, top: 6 })]}>{ring(44, 16)}</ZStack>,
    expandedCenter: <ZStack modifiers={[padding({ top: 6 }), open()]}>{words(16, 13)}</ZStack>,
    expandedBottom: (
      <Text modifiers={[font({ size: 12 }), foregroundStyle("#A1A1AA"), lineLimit(1), padding({ horizontal: 6, bottom: 8 })]}>
        {props.tone === "waiting" ? "Tap to answer" : props.tone === "done" ? "Tap to have a look" : "Tap to see what it's doing"}
      </Text>
    ),
  };
}

export default createLiveActivity("MatesBuildActivity", BuildLiveActivityView);
