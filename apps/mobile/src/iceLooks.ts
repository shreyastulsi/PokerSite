import { arcticHorizon as L, type Palette } from './palettes';

/**
 * MOCKS ONLY, not for merging. Three icier takes on the light theme. On the web build,
 * localStorage ice = a, b or c picks one (light theme only).
 *   a  bright ice: an ice-blue page so the pure white cards stand off it, a brighter blue, a brighter table
 *   b  glacier: the same colours with a glacier drawn behind the page (ice cliffs above, bergs below) and heavier snow
 *   c  whiteout: an almost pure white page under a low sun with a halo, wind-blown snow and a drift along the bottom
 */
export type IceLook = 'a' | 'b' | 'c';
export function iceLook(): IceLook | null {
  try {
    const saved = (globalThis as { localStorage?: { getItem(key: string): string | null } }).localStorage?.getItem('ice');
    if (saved === 'a' || saved === 'b' || saved === 'c') return saved;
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

export const ICE_PALETTES: Record<IceLook, Palette> = { a: bright, b: bright, c: whiteout };
