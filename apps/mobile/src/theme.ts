/**
 * Every colour, radius and spacing value in the app lives here and in
 * palettes.ts. Screens never write a hex value. To restyle the app, edit
 * palettes.ts only.
 *
 * The palette is chosen once, when the app starts: the player's saved choice,
 * or else the phone's light or dark setting. Changing it (Me > Appearance)
 * restarts the screens, which is why `colors` can stay a plain constant.
 */
import { Appearance } from 'react-native';
import { PALETTES, type Palette, type ThemeName } from './palettes';
import { savedThemeChoice } from './lib/themeChoice';
import { ICE_PALETTES, iceLook } from './iceLooks';

export const themeChoice = savedThemeChoice();
export const themeName: ThemeName = themeChoice === 'system' ? (Appearance.getColorScheme() === 'light' ? 'light' : 'dark') : themeChoice;
const ice = themeName === 'light' ? iceLook() : null;
export const colors: Palette = ice ? ICE_PALETTES[ice] : PALETTES[themeName];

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
export const APP_NAME = 'Polar Poker';
