/**
 * Polar Poker's two palettes. This file is plain data with no imports, so the
 * contrast test (test/theme.test.ts) can load it without a phone or a browser.
 *
 * Aurora is the dark theme: a polar night sky, navy to near black, with ice blue
 * for anything you can press and gold for "good", "live" and "online". Green is kept
 * out of text: it appears only in the aurora glow and as one avatar colour.
 * Arctic Horizon is the light theme: snow, frost and glacier blues with deep
 * blue ink. Both keep money gold and the four suit colours, so the table reads
 * the same way in either.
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
  /** The soft glow behind the top of the home and welcome screens: top, middle, and the ribbon across it. */
  sky: { top: string; mid: string; ribbonA: string; ribbonB: string; /** The snow mound the bear looks over. */ ridge: string; ridgeEdge: string };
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
  bg: '#06101A',
  surface: '#0C1C2A',
  surfaceRaised: '#13293B',
  surfaceSunken: '#030A11',
  border: '#22405A',
  text: '#EAF4FB',
  textDim: '#9FB7CA',
  textFaint: '#7391A8',
  accent: '#56B6F2',
  accentPressed: '#3A9BDB',
  onAccent: '#04203A',
  positive: '#F7D477',
  negative: '#FF7A7F',
  negativePressed: '#EB5A60',
  onNegative: '#2A0608',
  info: '#8CC8F5',
  warning: '#FF9F5A',
  owner: '#F7C55A',
  admin: '#3FD6C6',
  mention: '#A5D4FF',
  walletPill: '#12425F',
  overlay: 'rgba(2,8,14,0.72)',
  sky: { top: '#0E3554', mid: '#0A2238', ribbonA: '#3FE0B0', ribbonB: '#56B6F2', ridge: '#16324A', ridgeEdge: '#2C5673' },
  table: {
    felt: '#0F4B4A',
    feltEdge: '#0B3A3A',
    rail: '#3A6F96',
    plate: '#07131D',
    plateBorder: '#8FAEC6',
    plateEmpty: 'rgba(7,19,29,0.55)',
    plateActive: '#56B6F2',
    stack: '#F7D477',
    pot: '#FFD98A',
    potPill: '#082C2D',
    betPill: 'rgba(0,0,0,0.5)',
    chip: '#F2C14E',
    chipEdge: '#04203A',
    dealer: '#EAF4FB',
    onDealer: '#06101A',
  },
  card: {
    face: '#F7FAFD',
    edge: '#F7FAFD',
    back: '#2A6DB0',
    backEdge: '#CFE9FF',
    spades: '#111C26',
    hearts: '#D92D3F',
    diamonds: '#2476F0',
    clubs: '#1B8F4D',
  },
  avatars: ['#56B6F2', '#3FE0B0', '#F7C55A', '#FF9DB5', '#3FD6C6', '#B9A8FF', '#FF9A6B', '#A8DD6A'],
};

export const arcticHorizon: Palette = {
  bg: '#EEF3FA',
  surface: '#FFFFFF',
  surfaceRaised: '#E3ECF6',
  surfaceSunken: '#DCE7F3',
  border: '#BCCEE0',
  text: '#0D2233',
  textDim: '#44607A',
  textFaint: '#5C748C',
  accent: '#1565B0',
  accentPressed: '#0F4F8C',
  onAccent: '#FFFFFF',
  positive: '#8A5300',
  negative: '#C22D38',
  negativePressed: '#9F242D',
  onNegative: '#FFFFFF',
  info: '#1A5C9E',
  warning: '#A8480A',
  owner: '#8A5300',
  admin: '#0B6B75',
  mention: '#3D4FB8',
  walletPill: '#CFE3F6',
  overlay: 'rgba(13,34,51,0.45)',
  sky: { top: '#BFD9F0', mid: '#DCEAF7', ribbonA: '#FFFFFF', ribbonB: '#A9CBE8', ridge: '#FFFFFF', ridgeEdge: '#BCD3E8' },
  table: {
    felt: '#C5DDF1',
    feltEdge: '#A9C8E4',
    rail: '#5F88B0',
    plate: '#FFFFFF',
    plateBorder: '#3F678E',
    plateEmpty: 'rgba(255,255,255,0.5)',
    plateActive: '#1565B0',
    stack: '#8A5300',
    pot: '#6B4000',
    potPill: '#FFF6E0',
    betPill: 'rgba(255,255,255,0.85)',
    chip: '#A86400',
    chipEdge: '#FFFFFF',
    dealer: '#0D2233',
    onDealer: '#FFFFFF',
  },
  card: {
    face: '#FFFFFF',
    edge: '#557999',
    back: '#1B4E86',
    backEdge: '#0F2F52',
    spades: '#111C26',
    hearts: '#D92D3F',
    diamonds: '#2476F0',
    clubs: '#1B8F4D',
  },
  avatars: ['#1565B0', '#0A7558', '#8A5300', '#B0306A', '#0B6B75', '#5B45C2', '#B5441A', '#3F6B12'],
};

export const PALETTES = { dark: aurora, light: arcticHorizon } as const;
export type ThemeName = keyof typeof PALETTES;
