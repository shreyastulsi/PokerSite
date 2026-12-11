/**
 * Every colour, radius and spacing value in the app lives here. Screens never
 * write a hex value. To restyle the app, edit this file only.
 */
export const colors = {
  bg: '#0B0D10',
  surface: '#15181D',
  surfaceRaised: '#1D2128',
  surfaceSunken: '#07090B',
  border: '#2A2F38',
  text: '#F2F4F7',
  textDim: '#9AA3B2',
  textFaint: '#667085',
  accent: '#F5A524',
  accentPressed: '#D48A12',
  onAccent: '#1A1203',
  positive: '#3DDC97',
  negative: '#FF5A5F',
  info: '#5B8DEF',
  warning: '#F5A524',
  owner: '#3DDC97',
  admin: '#B794F6',
  mention: '#5B8DEF',
  overlay: 'rgba(0,0,0,0.6)',
  table: {
    felt: '#0F4C4A',
    feltEdge: '#0A3534',
    rail: '#23272E',
    plate: '#0B0D10',
    plateActive: '#F5A524',
    pot: '#FFD166',
    chip: '#F5A524',
    dealer: '#F2F4F7',
  },
  card: {
    face: '#F7F8FA',
    back: '#28406B',
    backEdge: '#3B5A94',
    spades: '#15181D',
    hearts: '#D7263D',
    diamonds: '#1D6FE0',
    clubs: '#1E8E4E',
  },
  avatars: ['#F5A524', '#5B8DEF', '#3DDC97', '#FF5A5F', '#B794F6', '#2EC4B6', '#FF8FAB', '#8AC926'],
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 18, pill: 999 } as const;
export const font = {
  h1: { fontSize: 28, fontWeight: '800' as const, letterSpacing: -0.5 },
  h2: { fontSize: 20, fontWeight: '700' as const },
  h3: { fontSize: 16, fontWeight: '700' as const },
  body: { fontSize: 15, fontWeight: '400' as const },
  small: { fontSize: 13, fontWeight: '400' as const },
  tiny: { fontSize: 11, fontWeight: '600' as const },
  mono: { fontVariant: ['tabular-nums' as const] },
};
export const APP_NAME = 'Homegame';
