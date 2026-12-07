import { ComposerPrimitive } from "@assistant-ui/react-native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, View } from "react-native";
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { VoiceDictationBar } from "./voice-dictation-bar";
import { ComposerPlusMenu, type PlusMenuOption } from "./composer-plus-menu";
import { ComposerCameraSheet } from "./composer-camera-sheet";
import { useChatColors } from "./chat-colors";
import { useComposerAttachments } from "./use-composer-attachments";
import { useComposerDictation } from "./use-composer-dictation";
import { useComposerMentions } from "./use-composer-mentions";
import { ComposerMentionMenu } from "./composer-mention-menu";
import { ComposerAppSelection, ComposerMateSelection } from "./composer-selections";
import { ComposerAttachmentStrip } from "./composer-attachment-strip";
import { ComposerControls } from "./composer-controls";

function ComposerSurface({ glass, children }: { glass: boolean; children: React.ReactNode }) {
  const colors = useChatColors();
  const style = {
    borderRadius: 28,
    borderCurve: "continuous" as const,
    backgroundColor: glass ? "transparent" : colors.composer,
  };
  return glass ? (
    <GlassView glassEffectStyle="regular" colorScheme="auto" style={style}>
      {children}
    </GlassView>
  ) : (
    <View style={style}>{children}</View>
  );
}

export function ChatComposer() {
  const attachmentModel = useComposerAttachments();
  const { uploads, pickPhotos, pickDocuments, handleCameraCapture } = attachmentModel;
  const mentions = useComposerMentions(uploads.length > 0);
  const {
    isVoiceActive,
    voiceStatus,
    liveTranscript,
    audioLevel,
    startVoice,
    stopVoice,
    sendVoice,
    cancelVoice,
  } = useComposerDictation(mentions.composerText);
  const [stopError, setStopError] = useState<string | null>(null);
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const colors = useChatColors();
  const handleSelectPlusOption = (option: PlusMenuOption) => {
    setIsPlusMenuOpen(false);
    if (option === "camera") {
      setIsCameraOpen(true);
    } else if (option === "photos") {
      void pickPhotos();
    } else if (option === "files") {
      void pickDocuments();
    }
  };

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then((enabled) => {
      if (mounted) setReduceTransparency(enabled);
    });
    return () => {
      mounted = false;
    };
  }, []);
  const useGlass =
    Platform.OS === "ios" &&
    !reduceTransparency &&
    isLiquidGlassAvailable() &&
    isGlassEffectAPIAvailable();
  return (
    <View style={{ width: "100%", maxWidth: 792, alignSelf: "center" }}>
      <ComposerMentionMenu mentions={mentions} colors={colors} />
      <ComposerCameraSheet
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={handleCameraCapture}
      />
      <ComposerPlusMenu
        isOpen={isPlusMenuOpen}
        useGlass={useGlass}
        colors={colors}
        onSelect={handleSelectPlusOption}
        onClose={() => setIsPlusMenuOpen(false)}
      />
      <ComposerSurface glass={useGlass}>
        {isVoiceActive ? (
          <View
            style={{
              width: "100%",
              flexDirection: "row",
              alignItems: "center",
              minHeight: 52,
              paddingHorizontal: 8,
              paddingVertical: 6,
              borderRadius: 28,
              borderCurve: "continuous",
              borderWidth: useGlass ? 0 : 1,
              borderColor: colors.border,
              backgroundColor: "transparent",
            }}
          >
            <VoiceDictationBar
              status={voiceStatus}
              transcript={liveTranscript}
              audioLevel={audioLevel}
              colors={colors}
              onStop={stopVoice}
              onSend={sendVoice}
              onCancel={cancelVoice}
            />
          </View>
        ) : (
          <ComposerPrimitive.Root
            style={{
              width: "100%",
              gap: 8,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 28,
              borderCurve: "continuous",
              borderWidth: useGlass ? 0 : 1,
              borderColor: colors.border,
              backgroundColor: "transparent",
            }}
          >
            <ComposerAppSelection mentions={mentions} colors={colors} />
            <ComposerAttachmentStrip model={attachmentModel} colors={colors} />
            <ComposerMateSelection mentions={mentions} colors={colors} />
            <ComposerControls
              stopError={stopError}
              setStopError={setStopError}
              mentions={mentions}
              uploading={uploads.length > 0}
              isPlusMenuOpen={isPlusMenuOpen}
              setIsPlusMenuOpen={setIsPlusMenuOpen}
              startVoice={startVoice}
              colors={colors}
            />
          </ComposerPrimitive.Root>
        )}
      </ComposerSurface>
    </View>
  );
}
