import { describe, expect, it } from 'vitest';
import { colors } from '../src/theme';

/** Contrast ratio between two hex colours, as defined by WCAG 2 (1 = same, 21 = black on white). */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [0, 2, 4].map((i) => {
      const c = parseInt(hex.slice(1 + i, 3 + i), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const TEXT = 4.5;   // ordinary text
const SHAPE = 3;    // large text, icons, outlines that carry meaning

describe('theme contrast', () => {
  const backgrounds = [colors.bg, colors.surface, colors.surfaceRaised];

  it('body and dim text read on every background', () => {
    for (const bg of backgrounds) {
      expect(contrast(colors.text, bg)).toBeGreaterThanOrEqual(7);
      expect(contrast(colors.textDim, bg)).toBeGreaterThanOrEqual(TEXT);
    }
  });

  it('faint text still reads where it is used: the page and panels', () => {
    expect(contrast(colors.textFaint, colors.bg)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.textFaint, colors.surface)).toBeGreaterThanOrEqual(TEXT);
  });

  it('button labels read on their buttons, pressed or not', () => {
    expect(contrast(colors.onAccent, colors.accent)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.onAccent, colors.accentPressed)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.onNegative, colors.negative)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.onNegative, colors.negativePressed)).toBeGreaterThanOrEqual(TEXT);
  });

  it('coloured text and tags read on the page and on panels', () => {
    const tones = [colors.accent, colors.positive, colors.negative, colors.info, colors.warning, colors.owner, colors.admin, colors.mention];
    for (const tone of tones) for (const bg of backgrounds) expect(contrast(tone, bg)).toBeGreaterThanOrEqual(TEXT);
  });

  it('avatar initials read on every avatar colour', () => {
    for (const avatar of colors.avatars) expect(contrast(colors.onAccent, avatar)).toBeGreaterThanOrEqual(TEXT);
  });

  it('the wallet pill reads', () => {
    expect(contrast(colors.text, colors.walletPill)).toBeGreaterThanOrEqual(7);
  });

  it('the table reads: plates, stacks, pot and chips', () => {
    const t = colors.table;
    expect(contrast(t.plateBorder, t.felt)).toBeGreaterThanOrEqual(SHAPE);
    expect(contrast(t.plateActive, t.felt)).toBeGreaterThanOrEqual(SHAPE);
    expect(contrast(t.stack, t.plate)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.text, t.plate)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.positive, t.plate)).toBeGreaterThanOrEqual(7);
    expect(contrast(t.pot, t.potPill)).toBeGreaterThanOrEqual(7);
    expect(contrast(t.chip, t.felt)).toBeGreaterThanOrEqual(SHAPE);
    expect(contrast(colors.text, t.felt)).toBeGreaterThanOrEqual(TEXT);
  });

  it('every suit reads on the card face', () => {
    const { face, spades, hearts, diamonds, clubs } = colors.card;
    // Suit marks and ranks are large and bold, so the large-text floor applies.
    for (const suit of [spades, hearts, diamonds, clubs]) expect(contrast(suit, face)).toBeGreaterThanOrEqual(3.5);
  });

  it('the black suit is clearly darker than the three coloured ones', () => {
    const { spades, hearts, diamonds, clubs } = colors.card;
    for (const suit of [hearts, diamonds, clubs]) expect(contrast(spades, suit)).toBeGreaterThanOrEqual(3.5);
  });

  it('a face-down card stands out from the felt and from a plate', () => {
    const { backEdge } = colors.card;
    expect(contrast(backEdge, colors.table.felt)).toBeGreaterThanOrEqual(SHAPE);
    expect(contrast(backEdge, colors.table.plate)).toBeGreaterThanOrEqual(SHAPE);
    expect(contrast(colors.card.back, colors.table.plate)).toBeGreaterThanOrEqual(SHAPE);
  });
});
