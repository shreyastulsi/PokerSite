import { arcticHorizon as L, type Palette } from './palettes';

/**
 * MOCKS ONLY, not for merging. Three icier takes on the light theme. On the web build,
 * localStorage ice = a, b or c picks one (light theme only).
 *   a  bright ice: an ice-blue page so the pure white cards stand off it, a brighter blue, a brighter table
 *   b  glacier: the same colours with a glacier drawn behind the page (ice cliffs above, bergs below) and heavier snow
 *   c  whiteout: an almost pure white page under a low sun with a halo, wind-blown snow and a drift along the bottom
 */
/**
 * And three blizzards (ice = w, s or g):
 *   w  whiteout: a white page fogged grey-blue, the snow drawn as its own shadow, driven hard across everything
 *   s  storm: a steel-blue storm sky so white snow shows; white cards with snow settled on them
 *   g  gusts: pale ice between gusts; every few seconds the wind fills the screen with snow and eases off
 */
/**
 * And an ice cave (ice = d, e or f): crystals of blue ice round the edge of the screen, frosted white
 * panels and deep navy buttons.   d  corners only   e  walls down both sides   f  the whole cave
 */
export type IceLook = 'a' | 'b' | 'c' | 'w' | 's' | 'g' | 'd' | 'e' | 'f';
export function caveLook(): 'd' | 'e' | 'f' | null {
  const look = iceLook();
  return look === 'd' || look === 'e' || look === 'f' ? look : null;
}
export function blizzardLook(): 'w' | 's' | 'g' | null {
  const look = iceLook();
  return look === 'w' || look === 's' || look === 'g' ? look : null;
}
export function iceLook(): IceLook | null {
  try {
    const saved = (globalThis as { localStorage?: { getItem(key: string): string | null } }).localStorage?.getItem('ice');
    if (saved === 'a' || saved === 'b' || saved === 'c' || saved === 'w' || saved === 's' || saved === 'g' || saved === 'd' || saved === 'e' || saved === 'f') return saved;
  } catch { /* no storage */ }
  return null;
}

const bright: Palette = {
  ...L,
  bg: '#DCF1FB', surface: '#FFFFFF', dock: '#C9E8F7', surfaceRaised: '#D3ECF9', surfaceSunken: '#BFE0F1', border: '#86C2E0',
  accent: '#0077B6', accentPressed: '#005F92', info: '#00679E', walletPill: '#BCE2F5',
  button: {
    top: '#1EA7E1', bottom: '#0069A6', sheen: 'rgba(255,255,255,0.55)', glow: 'rgba(0,119,182,0.42)',
    glass: 'rgba(255,255,255,0.88)', glassBorder: 'rgba(0,119,182,0.42)', glassPressed: 'rgba(0,119,182,0.14)',
  },
  sky: { ...L.sky, top: '#46BBF0', mid: '#BCE5F8', ribbonB: '#7FD4F5', ribbonC: '#0A8ED0', ridgeEdge: '#8CCBEA' },
  table: { ...L.table, felt: '#147DB6', feltCore: '#33A6DC', feltEdge: '#0A5A8C', rail: '#0B6FA8', frost: '#CFEFFB', plateBorder: '#1C7FB5' },
  card: { ...L.card, back: '#E6F6FD', backEdge: '#0B6FA8' },
};

const whiteout: Palette = {
  ...L,
  bg: '#FBFDFF', surface: '#FFFFFF', dock: '#EDF6FB', surfaceRaised: '#E6F2F9', surfaceSunken: '#DCEBF4', border: '#9FC6DB',
  accent: '#0A6FA8', walletPill: '#DDEFF8',
  sky: { ...L.sky, top: '#A9DCF4', mid: '#E6F5FC', ribbonB: '#BFE6F8' },
  table: { ...L.table, felt: '#1A76AA', feltCore: '#3D9CCB', frost: '#E3F5FC' },
};

const fog: Palette = {
  ...L,
  bg: '#F1F6F9', surface: '#FFFFFF', dock: '#E7F0F5', surfaceRaised: '#E3EDF3', surfaceSunken: '#D5E3EC', border: '#A3C0D0',
  sky: { ...L.sky, top: '#B4CCD9', mid: '#E1ECF2', ribbonA: '#FFFFFF', ribbonB: '#C6D9E3' },
  table: { ...L.table, felt: '#1B6F9E', feltCore: '#3A91BE', feltEdge: '#0C4B73', frost: '#E6F2F8' },
};
const storm: Palette = {
  ...L,
  bg: '#AFC5D2', surface: '#FFFFFF', dock: '#D3E1EA', surfaceRaised: '#E2ECF2', surfaceSunken: '#C2D4DF', border: '#7C9EB3',
  text: '#06202E', textDim: '#1E3B4D', textFaint: '#34566B', accent: '#075F90', accentPressed: '#054A72', walletPill: '#E2ECF2',
  button: { ...L.button, top: '#0E76AC', bottom: '#064A74', glass: 'rgba(255,255,255,0.9)' },
  sky: { ...L.sky, top: '#4F7690', mid: '#93AFC0', ribbonA: '#DCE9F0', ribbonB: '#7E9FB4', ridgeEdge: '#7C9EB3' },
  table: { ...L.table, felt: '#125B88', feltCore: '#1F79AD', feltEdge: '#083E61', rail: '#0C5A87', frost: '#DCEAF2', plateBorder: '#1D6A97' },
  card: { ...L.card, back: '#E6F1F7', backEdge: '#0C5A87' },
};
const gusts: Palette = {
  ...bright,
  bg: '#CFE4EF', dock: '#C3DCEA', surfaceRaised: '#D9EAF3', border: '#82B3CC',
  sky: { ...bright.sky, top: '#6FAECF', mid: '#B5D6E7' },
};

const cave: Palette = {
  ...L,
  bg: '#EDF7FC', surface: '#FFFFFF', dock: '#E1F1FA', surfaceRaised: '#E3F1F9', surfaceSunken: '#D3E8F4', border: '#A9D4EA',
  text: '#071A3D', textDim: '#2F4A6B', textFaint: '#4C6785',
  accent: '#0B3FA8', accentPressed: '#082F80', info: '#0B3FA8', walletPill: '#D5ECF8',
  button: {
    top: '#2A5FD6', bottom: '#0A2C8E', sheen: 'rgba(255,255,255,0.4)', glow: 'rgba(11,63,168,0.36)',
    glass: 'rgba(255,255,255,0.86)', glassBorder: 'rgba(11,63,168,0.36)', glassPressed: 'rgba(11,63,168,0.12)',
  },
  sky: { ...L.sky, top: '#6FC3EE', mid: '#CDEBF8', ribbonB: '#8FD6F5', ribbonC: '#1670C8', ridgeEdge: '#9BD0EA' },
  table: { ...L.table, felt: '#0F4FA8', feltCore: '#2470D0', feltEdge: '#082F78', rail: '#0C459A', frost: '#CDEBFA', plateBorder: '#1A56B0' },
  card: { ...L.card, back: '#E6F4FC', backEdge: '#0C459A' },
};

export const ICE_PALETTES: Record<IceLook, Palette> = { a: bright, b: bright, c: whiteout, w: fog, s: storm, g: gusts, d: cave, e: cave, f: cave };
