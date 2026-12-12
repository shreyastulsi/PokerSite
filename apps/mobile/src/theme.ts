/**
 * Every colour, radius and spacing value in the app lives here. Screens never
 * write a hex value. To restyle the app, edit this file only.
 */
/**
 * Our own palette. It keeps the familiar poker-app family (dark base, one blue
 * accent, green felt, four-colour deck) but every value is ours, and each pair
 * that carries text or meaning is picked by measured contrast. The pairs and
 * their floors are pinned in test/theme.test.ts, so a restyle that makes
 * something hard to read fails the tests.
 *
 * Two habits to keep: text on the accent and on avatars is dark ink, never
 * white (white on a bright blue is hard to read), and the four suits must stay
 * easy to tell apart from each other, not just from the card face.
 */
export const colors = {
  bg: '#0A0C10',
  surface: '#14171C',
  surfaceRaised: '#1C2027',
  surfaceSunken: '#06070A',
  border: '#2B313B',
  text: '#F3F5F8',
  textDim: '#A3ACBA',
  textFaint: '#7A8494',
  accent: '#4C9FFF',
  accentPressed: '#2F84E8',
  onAccent: '#06182E',
  positive: '#3DDC97',
  negative: '#FF6B6F',
  negativePressed: '#E5484D',
  onNegative: '#2A0608',
  info: '#8AB4F8',
  warning: '#F5A524',
  owner: '#F4C95D',
  admin: '#4FD1C5',
  mention: '#9CC2FF',
  walletPill: '#1B4A38',
  overlay: 'rgba(4,6,10,0.72)',
  table: {
    felt: '#1E4636',
    feltEdge: '#163529',
    rail: '#525C6C',
    plate: '#0C0E13',
    plateBorder: '#8E99AA',
    plateEmpty: 'rgba(12,14,19,0.55)',
    plateActive: '#4C9FFF',
    stack: '#F4C95D',
    pot: '#FFD166',
    potPill: '#10261D',
    betPill: 'rgba(0,0,0,0.5)',
    chip: '#F2B93B',
    dealer: '#F3F5F8',
  },
  card: {
    face: '#F7F8FA',
    back: '#D2553F',
    backEdge: '#F2D7A0',
    spades: '#14171C',
    hearts: '#D92D3F',
    diamonds: '#2476F0',
    clubs: '#1B8F4D',
  },
  avatars: ['#4C9FFF', '#3DDC97', '#F5A524', '#FF8FAB', '#4FD1C5', '#B9A3FF', '#FF8A5C', '#A8D65C'],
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
