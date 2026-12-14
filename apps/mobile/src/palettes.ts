/**
 * Polar Poker's two palettes. This file is plain data with no imports, so the
 * contrast test (test/theme.test.ts) can load it without a phone or a browser.
 *
 * Aurora is the dark theme, after the northern lights over Alaska: a night sky that
 * is almost black with indigo in it, ice cyan for anything you can press, gold for
 * money and for "good", "live" and "online", and violet for the quieter accents. The
 * lights themselves (a teal-green curtain rising into violet and magenta) are drawn
 * only in the sky behind the top of a screen. Green is never used for text, buttons,
 * the felt or avatars.
 * Arctic Horizon is the light theme, after a polar glacier: snow white, pale ice,
 * and the deep blue of compressed ice for ink, buttons and the table rail.
 * Both keep money gold and the four suit colours, so the table reads the same way
 * in either.
 *
 * Every pair that carries text or meaning is picked by measured contrast, and
 * the test pins the floors for both palettes.
 */
export interface Palette {
  bg: string; surface: string; surfaceRaised: string; surfaceSunken: string; border: string;
  text: string; textDim: string; textFaint: string;
  accent: string; accentPressed: string; onAccent: string;
  positive: string; negative: string; negativePressed: string; onNegative: string;
  info: string; warning: string; owner: string; admin: string; mention: string;
  walletPill: string; overlay: string;
  /** The sky behind the top of the home and welcome screens. */
  sky: {
    top: string; mid: string;
    /** Dark: the low, bright part of the lights, the violet above it and the magenta fringe. Light: snow, ice and the deep blue in a crevasse. */
    ribbonA: string; ribbonB: string; ribbonC: string;
    /** Stars in the dark theme; the sun's glare in the light one. */
    star: string;
    /** The snow mound the bear looks over. */
    ridge: string; ridgeEdge: string;
  };
  table: {
    felt: string; feltEdge: string; rail: string;
    plate: string; plateBorder: string; plateEmpty: string; plateActive: string;
    stack: string; pot: string; potPill: string; betPill: string;
    chip: string; chipEdge: string; dealer: string; onDealer: string;
  };
  card: { face: string; edge: string; back: string; backEdge: string; spades: string; hearts: string; diamonds: string; clubs: string };
  /** Avatar backgrounds. The initial on top is drawn in onAccent. */
  avatars: readonly string[];
}

export const aurora: Palette = {
  bg: '#050A16',
  surface: '#0B1428',
  surfaceRaised: '#132040',
  surfaceSunken: '#02050C',
  border: '#24365E',
  text: '#EFF5FF',
  textDim: '#A8B8D8',
  textFaint: '#788BB0',
  accent: '#4DD4F7',
  accentPressed: '#2DB6DC',
  onAccent: '#02202E',
  positive: '#FFD166',
  negative: '#FF6F7D',
  negativePressed: '#EC5163',
  onNegative: '#2A0509',
  info: '#9FE3FA',
  warning: '#FFA45C',
  owner: '#FFD166',
  admin: '#B9A0FF',
  mention: '#C7B6FF',
  walletPill: '#16295A',
  overlay: 'rgba(2,5,12,0.74)',
  sky: { top: '#1B1458', mid: '#0A1840', ribbonA: '#2FE6C0', ribbonB: '#8E6BFF', ribbonC: '#E668C8', star: '#FFFFFF', ridge: '#101D3A', ridgeEdge: '#CFE2FF' },
  table: {
    felt: '#0F2F6B',
    feltEdge: '#0A2252',
    rail: '#5C86CC',
    plate: '#060C1C',
    plateBorder: '#9DB5E6',
    plateEmpty: 'rgba(6,12,28,0.55)',
    plateActive: '#4DD4F7',
    stack: '#FFD166',
    pot: '#FFE08F',
    potPill: '#081B45',
    betPill: 'rgba(0,0,0,0.5)',
    chip: '#F2C14E',
    chipEdge: '#02202E',
    dealer: '#EFF5FF',
    onDealer: '#050A16',
  },
  card: {
    face: '#F7FAFF',
    edge: '#F7FAFF',
    back: '#3358C4',
    backEdge: '#D6E4FF',
    spades: '#111C26',
    hearts: '#D92D3F',
    diamonds: '#2476F0',
    clubs: '#1B8F4D',
  },
  avatars: ['#4DD4F7', '#B9A0FF', '#FFD166', '#FF9DB5', '#7FA8FF', '#E6A3F0', '#FF9A6B', '#9FE3FA'],
};

export const arcticHorizon: Palette = {
  bg: '#F0F7FB',
  surface: '#FFFFFF',
  surfaceRaised: '#E1F0F7',
  surfaceSunken: '#D6E8F1',
  border: '#B3D0DF',
  text: '#08202F',
  textDim: '#3B5B6E',
  textFaint: '#587486',
  accent: '#086A9F',
  accentPressed: '#06557F',
  onAccent: '#FFFFFF',
  positive: '#8A5300',
  negative: '#C22D38',
  negativePressed: '#9F242D',
  onNegative: '#FFFFFF',
  info: '#0B5F8F',
  warning: '#A8480A',
  owner: '#8A5300',
  admin: '#5B45C2',
  mention: '#3D4FB8',
  walletPill: '#CFE8F4',
  overlay: 'rgba(8,32,47,0.45)',
  sky: { top: '#7FCBEA', mid: '#CFEBF7', ribbonA: '#FFFFFF', ribbonB: '#8FD3EE', ribbonC: '#1C8FC0', star: '#FFFFFF', ridge: '#FFFFFF', ridgeEdge: '#A6D2E6' },
  table: {
    felt: '#AEDDF0',
    feltEdge: '#8CCBE6',
    rail: '#0F6C9C',
    plate: '#FFFFFF',
    plateBorder: '#2F6F92',
    plateEmpty: 'rgba(255,255,255,0.5)',
    plateActive: '#086A9F',
    stack: '#8A5300',
    pot: '#6B4000',
    potPill: '#FFF6E0',
    betPill: 'rgba(255,255,255,0.85)',
    chip: '#A86400',
    chipEdge: '#FFFFFF',
    dealer: '#08202F',
    onDealer: '#FFFFFF',
  },
  card: {
    face: '#FFFFFF',
    edge: '#4F7C96',
    back: '#0F6C9C',
    backEdge: '#083D5A',
    spades: '#111C26',
    hearts: '#D92D3F',
    diamonds: '#2476F0',
    clubs: '#1B8F4D',
  },
  avatars: ['#086A9F', '#5B45C2', '#8A5300', '#B0306A', '#1F5FBF', '#3D4FB8', '#B5441A', '#3E6480'],
};

export const PALETTES = { dark: aurora, light: arcticHorizon } as const;
export type ThemeName = keyof typeof PALETTES;
