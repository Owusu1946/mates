import { useAuth } from "@clerk/expo";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from "expo-audio";
import { File } from "expo-file-system";
import { useCallback, useEffect, useRef } from "react";
import { Alert, Linking } from "react-native";
import { resolveApiUrl } from "./chat-model";


const SPEECH: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: ".m4a",
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 32_000,
  isMeteringEnabled: true,
};
const MAX_MS = 3 * 60_000;
const MIN_MS = 500;

export const levelOf = (db: number) => Math.max(0, Math.min(1, (db + 55) / 55));

export function useDictation({ onLevel, onAutoStop }: { onLevel: (level: number) => void; onAutoStop?: () => void }) {
  const { getToken } = useAuth();
  const recorder = useAudioRecorder(SPEECH);
  const state = useAudioRecorderState(recorder, 80);
  const active = useRef(false);

  useEffect(() => {
    if (active.current && typeof state.metering === "number") onLevel(levelOf(state.metering));
  }, [state.metering, onLevel]);

  useEffect(() => {
    if (active.current && state.durationMillis >= MAX_MS) onAutoStop?.();
  }, [state.durationMillis, onAutoStop]);

  const finishRecording = useCallback(async () => {
    active.current = false;
    const duration = state.durationMillis;
    try {
      await recorder.stop();
    } catch {}
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    return { uri: recorder.uri, duration };
  }, [recorder, state.durationMillis]);

  const discard = (uri: string | null) => {
    if (!uri) return;
    try {
      new File(uri).delete();
    } catch {}
  };

  const start = useCallback(async () => {
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Microphone is off", "Allow microphone access in Settings to talk to your mates.", [
        { text: "Not now", style: "cancel" },
        { text: "Open Settings", onPress: () => void Linking.openSettings() },
      ]);
      return false;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      active.current = true;
      return true;
    } catch {
      Alert.alert("Couldn’t start the microphone", "Close other apps using it, then try again.");
      return false;
    }
  }, [recorder]);

  const stop = useCallback(async () => {
    const { uri, duration } = await finishRecording();
    if (!uri || duration < MIN_MS) {
      discard(uri);
      return "";
    }
    const base = resolveApiUrl();
    const token = await getToken();
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 40_000);
    try {
      if (!base || !token) throw new Error("not signed in");
      const audio = await new File(uri).arrayBuffer();
      const response = await fetch(`${base}/v1/transcribe`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "audio/mp4" },
        body: audio,
        signal: timeout.signal,
      });
      const data = (await response.json().catch(() => null)) as { text?: string; error?: { message?: string } } | null;
      if (!response.ok) throw new Error(data?.error?.message ?? `HTTP ${response.status}`);
      return data?.text?.trim() ?? "";
    } catch (error) {
      console.warn("dictation_failed", error instanceof Error ? error.message : String(error));
      Alert.alert("Couldn’t catch that", "Check your connection and try again.");
      return "";
    } finally {
      clearTimeout(timer);
      discard(uri);
    }
  }, [finishRecording, getToken]);

  const cancel = useCallback(async () => {
    const { uri } = await finishRecording();
    discard(uri);
  }, [finishRecording]);

  return { start, stop, cancel };
}
