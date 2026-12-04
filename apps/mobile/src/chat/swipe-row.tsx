import { type ReactNode, useRef } from "react";
import { Pressable, Text, View } from "react-native";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, { Extrapolation, interpolate, type SharedValue, useAnimatedReaction, useAnimatedStyle } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { haptic } from "../haptics";
import { ChatIcon, type ChatIconName } from "./chat-icon";

/**
 * A chat row you swipe, the way Messages and WhatsApp do: right for its quick action (pin), left
 * for More and Remove. The row follows your finger on the UI thread; past FULL_SWIPE a tick says
 * letting go will do the side's main action, and it does. Only one row stays open at a time.
 */

export type SwipeAction = { label: string; icon: ChatIconName; color: string; onPress: () => void };

/** Each revealed button's width. */
const BUTTON = 76;
/** Dragged this far, letting go does the side's first action. */
const FULL_SWIPE = 190;

/** The open row, so opening another closes it. */
let openRow: SwipeableMethods | null = null;

function Actions({ actions, side, translation, close }: { actions: SwipeAction[]; side: "left" | "right"; translation: SharedValue<number>; close: () => void }) {
  const width = actions.length * BUTTON;
  // A tick when the drag crosses into (or back out of) a full swipe.
  useAnimatedReaction(
    () => Math.abs(translation.value) >= FULL_SWIPE,
    (full, was) => {
      if (was !== null && full !== was) scheduleOnRN(haptic.selection);
    },
  );
  // Dragged past the buttons, they stretch to fill the gap rather than leave it empty.
  const fill = useAnimatedStyle(() => ({ width: Math.max(width, Math.abs(translation.value)) }));
  return (
    <Animated.View style={[{ flexDirection: side === "left" ? "row" : "row-reverse" }, fill]}>
      {actions.map((action, index) => (
        <ActionButton key={action.label} action={action} index={index} count={actions.length} side={side} translation={translation} close={close} />
      ))}
    </Animated.View>
  );
}

function ActionButton({ action, index, count, side, translation, close }: { action: SwipeAction; index: number; count: number; side: "left" | "right"; translation: SharedValue<number>; close: () => void }) {
  const style = useAnimatedStyle(() => {
    const dragged = Math.abs(translation.value);
    // Buttons grow in one after another as the row opens; on a full swipe the first takes the space.
    const shown = interpolate(dragged, [BUTTON * index, BUTTON * (index + 1)], [0, 1], Extrapolation.CLAMP);
    const full = dragged >= FULL_SWIPE;
    return {
      opacity: shown,
      transform: [{ scale: interpolate(shown, [0, 1], [0.6, 1]) }],
      flex: full ? (index === 0 ? count : 0.0001) : 1,
    };
  });
  return (
    <Animated.View style={[{ backgroundColor: action.color, overflow: "hidden" }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={action.label}
        onPress={() => {
          haptic.light();
          close();
          action.onPress();
        }}
        style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 4 }}
      >
        <ChatIcon name={action.icon} color="#fff" size={21} />
        <Text numberOfLines={1} style={{ color: "#fff", fontFamily: "DMSans_600SemiBold", fontSize: 12 }}>{action.label}</Text>
      </Pressable>
    </Animated.View>
  );
}

export function SwipeRow({ children, leading, trailing, enabled = true, background }: { children: ReactNode; leading: SwipeAction[]; trailing: SwipeAction[]; enabled?: boolean; background: string }) {
  const swipeable = useRef<SwipeableMethods>(null);
  // How far the row was dragged when it settled open: a full swipe does the side's first action.
  const lastTranslation = useRef<SharedValue<number> | null>(null);
  const close = () => swipeable.current?.close();
  return (
    <ReanimatedSwipeable
      ref={swipeable}
      enabled={enabled && (leading.length > 0 || trailing.length > 0)}
      friction={1.6}
      overshootFriction={6}
      leftThreshold={BUTTON * 0.6}
      rightThreshold={BUTTON * 0.6}
      overshootLeft={leading.length > 0}
      overshootRight={trailing.length > 0}
      dragOffsetFromLeftEdge={12}
      dragOffsetFromRightEdge={12}
      onSwipeableWillOpen={() => {
        if (openRow && openRow !== swipeable.current) openRow.close();
        openRow = swipeable.current;
        const dragged = lastTranslation.current?.value ?? 0;
        if (Math.abs(dragged) < FULL_SWIPE) return;
        const action = dragged > 0 ? leading[0] : trailing[0];
        if (!action) return;
        haptic.medium();
        close();
        action.onPress();
      }}
      onSwipeableClose={() => {
        if (openRow === swipeable.current) openRow = null;
      }}
      renderLeftActions={leading.length ? (_progress, translation) => {
        lastTranslation.current = translation;
        return <Actions actions={leading} side="left" translation={translation} close={close} />;
      } : undefined}
      renderRightActions={trailing.length ? (_progress, translation) => {
        lastTranslation.current = translation;
        return <Actions actions={trailing} side="right" translation={translation} close={close} />;
      } : undefined}
    >
      {/* The row covers the buttons until it's dragged aside. */}
      <View style={{ backgroundColor: background }}>{children}</View>
    </ReanimatedSwipeable>
  );
}
