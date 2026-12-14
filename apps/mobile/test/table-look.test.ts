import { describe, expect, it } from 'vitest';
import { EMOTES, THROWS } from '@poker/protocol';
import { mix } from '../src/lib/colorMix';
import { QUICK_LINES, REACTIONS, THROWABLES, reactionFor } from '../src/lib/reactions';

describe('reactions', () => {
  it('draws every reaction and every throw the server accepts, each with its own picture', () => {
    expect(REACTIONS.map((r) => r.code)).toEqual([...EMOTES]);
    expect(THROWABLES.map((r) => r.code)).toEqual([...THROWS]);
    const glyphs = [...REACTIONS, ...THROWABLES].map((r) => r.glyph);
    expect(new Set(glyphs).size).toBe(glyphs.length);
    expect([...REACTIONS, ...THROWABLES].every((r) => r.label.length > 0)).toBe(true);
  });

  it('shows a code it does not know as its own text instead of nothing', () => {
    expect(reactionFor('from-a-newer-build')).toEqual({ glyph: 'from-a-newer-build', label: 'from-a-newer-build' });
  });

  it('keeps the one-tap chat lines short enough for a speech bubble', () => {
    expect(QUICK_LINES.every((line) => line.length <= 16)).toBe(true);
  });
});

describe('mixing colours', () => {
  it('returns either end at 0 and 1 and the midpoint between', () => {
    expect(mix('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(mix('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mix('#102030', '#102030', 0.3)).toBe('#102030');
  });
});
