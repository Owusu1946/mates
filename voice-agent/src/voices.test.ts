import { describe, expect, it } from 'vitest';
import { elevenVoiceFor, VOICE_NAMES } from './voices.ts';

describe('call voices', () => {
  const ids = VOICE_NAMES.map((_, i) => `eleven-${i}`);

  it('gives each of the API voice names its own ElevenLabs voice, in order', () => {
    expect(elevenVoiceFor('Ashley', ids)).toBe('eleven-0');
    expect(elevenVoiceFor('Alex', ids)).toBe('eleven-9');
    expect(new Set(VOICE_NAMES.map((name) => elevenVoiceFor(name, ids))).size).toBe(VOICE_NAMES.length);
  });

  it('stays on the old voices unless all ten are set, so two mates never share one', () => {
    expect(elevenVoiceFor('Ashley', ids.slice(0, 9))).toBeNull();
    expect(elevenVoiceFor('Ashley', [])).toBeNull();
    expect(elevenVoiceFor('Nobody', ids)).toBeNull();
  });
});
