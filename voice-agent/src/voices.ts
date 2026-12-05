import { inference } from '@livekit/agents';
import * as elevenlabs from '@livekit/agents-plugin-elevenlabs';

/**
 * Each mate's call voice. The API gives every mate one of ten voice names, stable per mate and
 * never shared by two mates on one call (apps/api/src/calls.ts VOICES, in this order).
 *
 * With ELEVEN_API_KEY and ten ElevenLabs voice IDs in ELEVEN_VOICE_IDS (comma-separated, in the
 * same order), mates speak through ElevenLabs with your own account: LiveKit Inference retired
 * ElevenLabs on 31 August 2026 (docs.livekit.io/agents/models/tts/elevenlabs). The model is
 * Eleven v4 Turbo by default, ElevenLabs' most expressive real-time model (~100ms; the plugin
 * sends v4 models through its text-to-dialogue WebSocket). Otherwise, Inworld through LiveKit
 * Inference, as before.
 */

export const VOICE_NAMES = ['Ashley', 'Dennis', 'Sarah', 'Shaun', 'Olivia', 'Arthur', 'Zoe', 'Clive', 'Amara', 'Alex'] as const;
export const ELEVEN_MODEL = process.env.ELEVEN_TTS_MODEL || 'eleven_v4_turbo';

/** The ElevenLabs voice for an API voice name, or null when ElevenLabs isn't fully set up. */
export function elevenVoiceFor(name: string, ids = (process.env.ELEVEN_VOICE_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean)) {
  const slot = VOICE_NAMES.indexOf(name as (typeof VOICE_NAMES)[number]);
  // All ten or none: a short list would give two mates on one call the same voice.
  if (slot < 0 || ids.length !== VOICE_NAMES.length) return null;
  return ids[slot]!;
}

/** The speech engine for a mate on a call. */
export function ttsFor(voice: string) {
  const eleven = process.env.ELEVEN_API_KEY ? elevenVoiceFor(voice) : null;
  return eleven
    ? new elevenlabs.TTS({ model: ELEVEN_MODEL, voiceId: eleven, language: 'en' })
    : new inference.TTS({ model: 'inworld/inworld-tts-2', voice, language: 'en' });
}
