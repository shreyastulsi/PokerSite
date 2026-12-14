import { describe, expect, it } from 'vitest';
import { EMOTES, THROWS } from '@poker/protocol';
import { BEAR_COUNT, BEAR_LOOKS, bearLook } from '../src/lib/bearLooks';
import { mix } from '../src/lib/colorMix';
import { QUICK_LINES, REACTIONS, THROWABLES, reactionFor } from '../src/lib/reactions';

describe('the bear avatars', () => {
  it('has one bear for every avatar number the server stores (0 to 63)', () => {
    expect(BEAR_COUNT).toBe(64);
    expect(BEAR_LOOKS).toHaveLength(64);
  });

  it('gives every number a different bear', () => {
    const seen = new Set(BEAR_LOOKS.map((look) => [look.fur, look.hat, look.eyes, look.neck].join('/')));
    expect(seen.size).toBe(64);
  });

  it('never puts a hat on a bear wearing headphones, which would be drawn through each other', () => {
    expect(BEAR_LOOKS.filter((look) => look.neck === 'phones' && look.hat !== 'none')).toEqual([]);
  });

  it('still returns a bear for a number outside the set', () => {
    expect(bearLook(64)).toEqual(bearLook(0));
    expect(bearLook(-1)).toEqual(bearLook(63));
    expect(bearLook(Number.NaN)).toEqual(bearLook(0));
  });
});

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
