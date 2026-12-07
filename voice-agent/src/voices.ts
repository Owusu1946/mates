import { inference } from '@livekit/agents';
import * as elevenlabs from '@livekit/agents-plugin-elevenlabs';

// LiveKit Inference no longer provides ElevenLabs; use its plugin directly.

export const VOICE_NAMES = ['Ashley', 'Dennis', 'Sarah', 'Shaun', 'Olivia', 'Arthur', 'Zoe', 'Clive', 'Amara', 'Alex'] as const;
export const ELEVEN_MODEL = process.env.ELEVEN_TTS_MODEL || 'eleven_v4_turbo';

export function elevenVoiceFor(name: string, ids = (process.env.ELEVEN_VOICE_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean)) {
  const slot = VOICE_NAMES.indexOf(name as (typeof VOICE_NAMES)[number]);
  if (slot < 0 || ids.length !== VOICE_NAMES.length) return null;
  return ids[slot]!;
}

export function ttsFor(voice: string) {
  const eleven = process.env.ELEVEN_API_KEY ? elevenVoiceFor(voice) : null;
  return eleven
    ? new elevenlabs.TTS({ model: ELEVEN_MODEL, voiceId: eleven, language: 'en' })
    : new inference.TTS({ model: 'inworld/inworld-tts-2', voice, language: 'en' });
}
