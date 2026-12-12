/**
 * Every colour, radius and spacing value in the app lives here. Screens never
 * write a hex value. To restyle the app, edit this file only.
 */
/**
 * The palette follows the research in planning-docs/technical/pure/06 (part 2):
 * a near-black base, one blue accent, a muted green felt and a four-colour deck.
 * Those values were sampled from public screenshots and are approximate. The
 * doc's advice is to move to a palette of our own before public launch.
 */
export const colors = {
  bg: '#060606',
  surface: '#161617',
  surfaceRaised: '#212122',
  surfaceSunken: '#000000',
  border: '#2E2E30',
  text: '#F8F8F8',
  textDim: '#A1A1A6',
  textFaint: '#6B6B70',
  accent: '#0091FF',
  accentPressed: '#0062CB',
  onAccent: '#FFFFFF',
  positive: '#40F8B0',
  negative: '#FF0034',
  negativePressed: '#C8002A',
  info: '#60A8F8',
  warning: '#F8B808',
  owner: '#60F8A0',
  admin: '#C060F8',
  mention: '#9838E0',
  walletPill: '#3B537C',
  overlay: 'rgba(0,0,0,0.7)',
  table: {
    felt: '#253A29',
    feltEdge: '#1C2D1F',
    rail: '#2B2119',
    plate: '#0A0A18',
    plateBorder: '#684090',
    plateEmpty: 'rgba(10,10,24,0.6)',
    plateActive: '#0091FF',
    stack: '#F8B808',
    pot: '#F8D000',
    potPill: '#162218',
    betPill: 'rgba(0,0,0,0.5)',
    chip: '#F8B808',
    dealer: '#F8F8F8',
  },
  card: {
    face: '#F8F8F8',
    back: '#102F60',
    backEdge: '#3B537C',
    spades: '#111111',
    hearts: '#9D2123',
    diamonds: '#174C81',
    clubs: '#1D661D',
  },
  avatars: ['#0091FF', '#60F8A0', '#C060F8', '#F8B808', '#F06068', '#00A8F8', '#9868F8', '#40F8B0'],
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
