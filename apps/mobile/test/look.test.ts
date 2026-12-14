import { describe, expect, it } from 'vitest';
import { EMOTES, isLookCode } from '@poker/protocol';
import { EXPRESSIONS, SLOTS, decodeLook, encodeLook, lookFrom, lookOf, randomLook, validCode, type Look } from '../src/lib/look';
import { personBadgeSvg, personSvg } from '../src/lib/personArt';
import { reactionFace } from '../src/lib/reactions';
import { STICKERS, plainText, stickerOf, stickerText } from '../src/lib/stickers';

const every = (count: number) => Array.from({ length: count }, (_, i) => i);

describe('a look and its code', () => {
  it('survives the trip to a code and back, for every choice in every slot', () => {
    for (const slot of SLOTS) {
      for (const value of every(slot.count)) {
        const look = { ...lookFrom('base'), [slot.key]: value } as Look;
        expect(decodeLook(encodeLook(look))).toEqual(look);
      }
    }
  });

  it('writes codes the server accepts', () => {
    for (const seed of ['a', 'bo', 'user-123', '']) {
      const code = encodeLook(lookFrom(seed));
      expect(code).toHaveLength(SLOTS.length);
      expect(isLookCode(code)).toBe(true);
      expect(validCode(code)).toBe(true);
    }
    expect(isLookCode(encodeLook(randomLook()))).toBe(true);
  });

  it('still draws a code that is too short, too long or holds a choice this build does not have', () => {
    const first = Object.fromEntries(SLOTS.map((slot) => [slot.key, 0]));
    expect(decodeLook('')).toEqual(first);
    expect(decodeLook('zzzzzzzzzzzzzzzzzzzzzzzzzzzz')).toEqual(first);
    expect(decodeLook('1')).toEqual({ ...first, skin: 1 });
    expect(decodeLook('!?')).toEqual(first);
  });

  it('gives a player with no avatar one of their own, the same every time and different from the next player', () => {
    const ann = { id: 'user-ann', displayName: 'Ann', look: '' };
    expect(lookOf(ann)).toEqual(lookOf({ ...ann }));
    const many = new Set(every(40).map((i) => encodeLook(lookOf({ id: `user-${i}`, displayName: 'x', look: '' }))));
    expect(many.size).toBeGreaterThan(36);
  });

  it('uses the avatar a player built in place of the made-up one', () => {
    const built = encodeLook({ ...lookFrom('x'), hat: 4, outfit: 2 });
    expect(encodeLook(lookOf({ id: 'user-ann', displayName: 'Ann', look: built }))).toBe(built);
  });
});

describe('the avatar drawing', () => {
  const looks = [...every(30).map((i) => lookFrom(`seed-${i}`)), ...SLOTS.flatMap((slot) => every(slot.count).map((value) => ({ ...lookFrom('part'), [slot.key]: value }) as Look))];

  it('draws every part with every face, with nothing left undefined', () => {
    for (const look of looks) {
      for (const expression of EXPRESSIONS) {
        const svg = personSvg(look, { expression, id: 't' });
        expect(svg.startsWith('<svg')).toBe(true);
        expect(svg).not.toMatch(/undefined|NaN|\[object/);
      }
    }
  });

  it('changes the picture when a part changes', () => {
    const base = lookFrom('part');
    for (const slot of SLOTS) {
      if (slot.key === 'backdrop') continue; // Only seen in the round frame, checked below.
      // The colour of a hat that is not worn cannot show, so compare with a hat on.
      const worn = { ...base, hat: 1, hair: 1, beard: 0 };
      const pictures = new Set(every(slot.count).map((value) => personSvg({ ...worn, [slot.key]: value }, { id: 't' })));
      expect(pictures.size, slot.key).toBe(slot.count);
    }
    expect(new Set(every(8).map((backdrop) => personBadgeSvg({ ...base, backdrop }, { id: 't' }))).size).toBe(8);
  });

  it('pulls a different face for every expression', () => {
    const look = lookFrom('face');
    expect(new Set(EXPRESSIONS.map((expression) => personSvg(look, { expression, id: 't' }))).size).toBe(EXPRESSIONS.length);
  });

  it('keeps the names of its cut-out shapes apart when two avatars share a screen', () => {
    const look = { ...lookFrom('clip'), hat: 1 };
    expect(personSvg(look, { id: 'one' })).toContain('one-under');
    expect(personSvg(look, { id: 'two' })).not.toContain('one-under');
  });
});

describe('faces at the table and stickers', () => {
  it('has a face for every reaction the server accepts', () => {
    for (const code of EMOTES) expect(EXPRESSIONS).toContain(reactionFace(code));
    expect(EXPRESSIONS).toContain(reactionFace('something-new'));
  });

  it('sends a sticker as chat text and reads it back', () => {
    for (const sticker of STICKERS) expect(stickerOf(stickerText(sticker.code))).toBe(sticker);
    expect(new Set(STICKERS.map((s) => s.code)).size).toBe(STICKERS.length);
    for (const sticker of STICKERS) expect(EXPRESSIONS).toContain(sticker.face);
  });

  it('leaves ordinary messages alone, including ones that only mention a sticker', () => {
    expect(stickerOf('gg')).toBeNull();
    expect(stickerOf('look: [sticker:gg]')).toBeNull();
    expect(stickerOf('[sticker:not-a-real-one]')).toBeNull();
    expect(plainText('nice hand')).toBe('nice hand');
    expect(plainText('[sticker:gg]')).toBe('GG');
  });
});
