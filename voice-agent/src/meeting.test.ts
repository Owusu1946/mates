import { describe, expect, it } from 'vitest';
import { addressed } from './mates.ts';

describe('a mate in a meeting', () => {
  it('knows when it is being spoken to', () => {
    expect(addressed('Ama, what did we promise the beta testers?', 'Ama')).toBe(true);
    expect(addressed('can you check that, ama?', 'Ama')).toBe(true);
    expect(addressed('Mates, take a note of that', 'Ama')).toBe(true);
    expect(addressed('Ama Serwaa, are you there?', 'Ama Serwaa')).toBe(true);
    expect(addressed('Okay so the launch is on the 24th', 'Ama')).toBe(false);
    expect(addressed('That was amazing work', 'Ama')).toBe(false);
  });
});
