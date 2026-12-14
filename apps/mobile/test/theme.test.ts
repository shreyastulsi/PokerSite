import { describe, expect, it } from 'vitest';
import { PALETTES, type Palette } from '../src/palettes';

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

describe.each(Object.entries(PALETTES) as [string, Palette][])('%s theme contrast', (_name, colors) => {
  const backgrounds = [colors.bg, colors.surface, colors.surfaceRaised];

  it('body and dim text read on every background', () => {
    for (const bg of backgrounds) {
      expect(contrast(colors.text, bg)).toBeGreaterThanOrEqual(7);
      expect(contrast(colors.textDim, bg)).toBeGreaterThanOrEqual(TEXT);
    }
  });

  it('faint text still reads where it is used: the page and panels', () => {
    expect(contrast(colors.textFaint, colors.bg)).toBeGreaterThanOrEqual(4.3);
    expect(contrast(colors.textFaint, colors.surface)).toBeGreaterThanOrEqual(TEXT);
  });

  it('button labels read on their buttons, pressed or not', () => {
    expect(contrast(colors.onAccent, colors.accent)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.onAccent, colors.accentPressed)).toBeGreaterThanOrEqual(TEXT);
    // A lit button is a gradient: its words must read at the light end and at the deep end.
    expect(contrast(colors.onAccent, colors.button.top)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.onAccent, colors.button.bottom)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.onNegative, colors.negative)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.onNegative, colors.negativePressed)).toBeGreaterThanOrEqual(TEXT);
  });

  it('coloured text and tags read on the page and on panels', () => {
    const tones = [colors.accent, colors.positive, colors.negative, colors.info, colors.warning, colors.owner, colors.admin, colors.mention];
    for (const tone of tones) for (const bg of backgrounds) expect(contrast(tone, bg), `${tone} on ${bg}`).toBeGreaterThanOrEqual(TEXT);
  });

  it('avatar initials read on every avatar colour', () => {
    for (const avatar of colors.avatars) expect(contrast(colors.onAccent, avatar), avatar).toBeGreaterThanOrEqual(TEXT);
  });

  it('the wallet pill reads', () => {
    expect(contrast(colors.text, colors.walletPill)).toBeGreaterThanOrEqual(7);
  });

  it('the table reads: plates, stacks, pot, chips and the dealer button', () => {
    const t = colors.table;
    // A name plate stands off the felt by its face or, where the face is as dark as the felt, by its edge.
    expect(Math.max(contrast(t.plate, t.felt), contrast(t.plateBorder, t.felt))).toBeGreaterThanOrEqual(SHAPE);
    expect(contrast(t.plateActive, t.felt)).toBeGreaterThanOrEqual(SHAPE);
    expect(contrast(t.stack, t.plate)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.text, t.plate)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.textDim, t.plate)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(colors.positive, t.plate)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(t.pot, t.potPill)).toBeGreaterThanOrEqual(7);
    // Words written straight on the felt, out at the felt's own colour and in the brighter middle.
    expect(contrast(t.onFelt, t.felt)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(t.onFelt, t.feltCore)).toBeGreaterThanOrEqual(SHAPE);
    expect(contrast(t.onFeltLoud, t.felt)).toBeGreaterThanOrEqual(TEXT);
    // A chip shows on the felt by its body or by its edge.
    expect(Math.max(contrast(t.chip, t.felt), contrast(t.chipEdge, t.felt))).toBeGreaterThanOrEqual(SHAPE);
    // Face-down cards must not sink into the felt: the back or its edge stands off it.
    expect(Math.max(contrast(colors.card.back, t.felt), contrast(colors.card.backEdge, t.felt))).toBeGreaterThanOrEqual(SHAPE);
    expect(contrast(t.onDealer, t.dealer)).toBeGreaterThanOrEqual(7);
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

  it('cards stand out from the felt and from a plate, face up or face down', () => {
    const { face, edge, back, backEdge } = colors.card;
    const { felt, plate } = colors.table;
    // A face-up card is told apart by its face or, where the face is close to what is behind it, by its edge.
    expect(Math.max(contrast(face, felt), contrast(edge, felt))).toBeGreaterThanOrEqual(SHAPE);
    expect(Math.max(contrast(back, felt), contrast(backEdge, felt))).toBeGreaterThanOrEqual(SHAPE);
    expect(Math.max(contrast(back, plate), contrast(backEdge, plate))).toBeGreaterThanOrEqual(SHAPE);
  });
});
