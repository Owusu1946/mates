import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/account.ts";

/**
 * Your voice, as words while you speak: the mic is recorded in short Opus chunks and streamed to
 * the API's live dictation (GET /v1/transcribe/live), which sends back a guess for the phrase being
 * spoken (`interim`, light) and each phrase once it settles (`settled`). Stopping waits a moment for
 * the last words, so what you said is whole; cancelling drops it.
 */

export type LiveDictation = {
  active: boolean;
  /** The mic is opening and the connection starting: say something, it's buffered. */
  starting: boolean;
  /** When it started listening, for the clock. */
  startedAt: number | null;
  settled: string;
  interim: string;
  /** How loud you are right now, 0 to 1, for the meter. */
  level: number;
  error: string | null;
  start(): void;
  /** Stops listening; resolves with everything said once the last words settle. */
  stop(): Promise<string>;
  cancel(): void;
};

/** Short enough for words to come back as you speak. */
const CHUNK_MS = 250;
/** How long to wait for the last words after you stop. */
const LAST_WORDS_MS = 4_000;

const liveUrl = () => {
  const api = import.meta.env.VITE_API_URL ?? "";
  return `${api.replace(/\/$/, "").replace(/^http/, "ws")}/v1/transcribe/live`;
};
const join = (parts: string[]) => parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

type Session = {
  socket: WebSocket;
  recorder: MediaRecorder;
  stream: MediaStream;
  audio: AudioContext;
  frame: number;
  ready: boolean;
  waiting: Blob[];
  finals: string[];
  interim: string;
  finished: ((text: string) => void) | null;
};

export function useLiveDictation(options: { onPause?: () => void } = {}): LiveDictation {
  const { getToken } = useAuth();
  const [state, setState] = useState({ active: false, starting: false, startedAt: null as number | null, settled: "", interim: "", level: 0, error: null as string | null });
  const session = useRef<Session | null>(null);
  const onPause = useRef(options.onPause);
  useEffect(() => {
    onPause.current = options.onPause;
  });

  const close = (current: Session) => {
    cancelAnimationFrame(current.frame);
    if (current.recorder.state !== "inactive") current.recorder.stop();
    for (const track of current.stream.getTracks()) track.stop();
    void current.audio.close().catch(() => undefined);
    if (current.socket.readyState <= WebSocket.OPEN) current.socket.close();
  };

  const end = (current: Session, text: string) => {
    if (session.current !== current) return;
    session.current = null;
    close(current);
    current.finished?.(text);
    setState((previous) => ({ ...previous, active: false, starting: false, startedAt: null, interim: "", level: 0 }));
  };

  async function start() {
    if (session.current) return;
    setState({ active: true, starting: true, startedAt: Date.now(), settled: "", interim: "", level: 0, error: null });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      setState((previous) => ({ ...previous, active: false, starting: false, startedAt: null, error: "Mates can’t hear you. Check that the microphone is allowed." }));
      return;
    }
    const token = await getToken().catch(() => null);
    const socket = new WebSocket(liveUrl());
    const recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 32_000 });
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 256;
    audio.createMediaStreamSource(stream).connect(analyser);
    const current: Session = { socket, recorder, stream, audio, frame: 0, ready: false, waiting: [], finals: [], interim: "", finished: null };
    session.current = current;

    // The meter: loudness, a few times a second is plenty to look alive.
    const samples = new Uint8Array(analyser.frequencyBinCount);
    let lastLevel = 0;
    const measure = () => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
      const level = Math.min(1, peak / 64);
      if (Math.abs(level - lastLevel) > 0.05) {
        lastLevel = level;
        setState((previous) => ({ ...previous, level }));
      }
      current.frame = requestAnimationFrame(measure);
    };
    current.frame = requestAnimationFrame(measure);

    recorder.ondataavailable = (event) => {
      if (!event.data.size) return;
      if (current.ready && socket.readyState === WebSocket.OPEN) socket.send(event.data);
      else current.waiting.push(event.data);
    };
    socket.onopen = () => socket.send(JSON.stringify({ type: "start", token }));
    socket.onmessage = (event) => {
      let message: { type?: string; text?: string; final?: boolean; message?: string };
      try {
        message = JSON.parse(String(event.data)) as typeof message;
      } catch {
        return;
      }
      if (message.type === "ready") {
        current.ready = true;
        for (const chunk of current.waiting.splice(0)) socket.send(chunk);
        setState((previous) => ({ ...previous, starting: false }));
      } else if (message.type === "words") {
        if (message.final) {
          if (message.text) current.finals.push(message.text);
          current.interim = "";
        } else current.interim = message.text ?? "";
        setState((previous) => ({ ...previous, settled: join(current.finals), interim: current.interim }));
      } else if (message.type === "pause") onPause.current?.();
      else if (message.type === "done") end(current, message.text || join([...current.finals, current.interim]));
      else if (message.type === "error") {
        setState((previous) => ({ ...previous, error: message.message ?? "Voice typing stopped." }));
        end(current, join([...current.finals, current.interim]));
      }
    };
    socket.onclose = () => end(current, join([...current.finals, current.interim]));
    recorder.start(CHUNK_MS);
  }

  function stop(): Promise<string> {
    const current = session.current;
    if (!current) return Promise.resolve(state.settled);
    return new Promise((resolve) => {
      current.finished = resolve;
      // The last chunk goes, then the API is asked for the last words.
      current.recorder.onstop = () => {
        if (current.socket.readyState === WebSocket.OPEN) current.socket.send(JSON.stringify({ type: "stop" }));
      };
      if (current.recorder.state !== "inactive") current.recorder.stop();
      else if (current.socket.readyState === WebSocket.OPEN) current.socket.send(JSON.stringify({ type: "stop" }));
      setTimeout(() => end(current, join([...current.finals, current.interim])), LAST_WORDS_MS);
    });
  }

  function cancel() {
    const current = session.current;
    if (!current) return;
    current.finished = null;
    end(current, "");
    setState((previous) => ({ ...previous, settled: "", interim: "" }));
  }

  // Leaving drops whatever was being heard.
  useEffect(() => () => void (session.current && close(session.current)), []);

  return { ...state, start: () => void start(), stop, cancel };
}
