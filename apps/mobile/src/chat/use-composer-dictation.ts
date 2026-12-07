import { useAui } from "@assistant-ui/react-native";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { markSendTapped } from "./chat-timing";
import * as Haptics from "expo-haptics";
import { useDictation } from "./use-dictation";
import { startVoiceTranscription, type VoiceTranscriptionSession } from "./voice-transcription";

export function useComposerDictation(composerText: string) {
  const aui = useAui();
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<"listening" | "transcribing">("listening");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0.3);
  const voiceSessionRef = useRef<VoiceTranscriptionSession | null>(null);
  const originalTextRef = useRef("");

  const nativeVoice = Platform.OS !== "web";
  const stopVoiceRef = useRef<() => void>(() => {});
  const dictation = useDictation({
    onLevel: setAudioLevel,
    onAutoStop: () => stopVoiceRef.current(),
  });
  const dictationRef = useRef(dictation);
  dictationRef.current = dictation;
  const finishVoice = async () => {
    if (nativeVoice) return dictation.stop();
    const session = voiceSessionRef.current;
    voiceSessionRef.current = null;
    return session ? (await session.stop()) || liveTranscript : liveTranscript;
  };

  useEffect(() => {
    return () => {
      if (voiceSessionRef.current) {
        voiceSessionRef.current.cancel();
        voiceSessionRef.current = null;
      }
      void dictationRef.current.cancel();
    };
  }, []);

  const startVoice = async () => {
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {}
    originalTextRef.current = composerText;
    setLiveTranscript("");
    setAudioLevel(0.25);
    setVoiceStatus("listening");
    setIsVoiceActive(true);

    if (nativeVoice) {
      if (!(await dictation.start())) setIsVoiceActive(false);
      return;
    }
    const session = startVoiceTranscription({
      onInterim: (text) => {
        setLiveTranscript(text);
      },
      onAudioLevel: (level) => {
        setAudioLevel(level);
      },
      onError: (err) => {
        console.warn("Voice dictation error:", err);
      },
    });
    voiceSessionRef.current = session;
  };

  const stopVoice = async () => {
    setVoiceStatus("transcribing");
    const finalSpeech = await finishVoice();

    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {}

    setIsVoiceActive(false);
    setVoiceStatus("listening");

    const spokenText = finalSpeech.trim();
    if (spokenText) {
      const prev = originalTextRef.current.trim();
      const updated = prev ? `${prev} ${spokenText}` : spokenText;
      aui.composer.setText(updated);
    }
    setLiveTranscript("");
  };

  stopVoiceRef.current = () => void stopVoice();

  const sendVoice = async () => {
    setVoiceStatus("transcribing");
    const finalSpeech = await finishVoice();

    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {}

    setIsVoiceActive(false);
    setVoiceStatus("listening");

    const spokenText = finalSpeech.trim();
    if (spokenText) {
      const prev = originalTextRef.current.trim();
      const updated = prev ? `${prev} ${spokenText}` : spokenText;
      aui.composer.setText(updated);
      setTimeout(() => {
        markSendTapped();
        aui.composer.send();
      }, 50);
    }
    setLiveTranscript("");
  };

  const cancelVoice = () => {
    if (voiceSessionRef.current) {
      voiceSessionRef.current.cancel();
      voiceSessionRef.current = null;
    }
    if (nativeVoice) void dictation.cancel();
    setIsVoiceActive(false);
    setVoiceStatus("listening");
    setLiveTranscript("");
  };

  return {
    isVoiceActive,
    voiceStatus,
    liveTranscript,
    audioLevel,
    startVoice,
    stopVoice,
    sendVoice,
    cancelVoice,
  };
}
