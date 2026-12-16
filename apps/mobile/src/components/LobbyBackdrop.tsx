import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors, themeName } from '@/theme';

// Faint mineral bands follow the walls of the glacier past the end of the skyline.
const iceStrata = [
  'M-7 2 C9 16 16 20 8 32 S8 49 17 61 S14 87 1 104',
  'M-3 1 C14 16 23 20 14 33 S13 51 22 62 S20 89 6 106',
  'M1 -3 C15 13 29 19 19 33 S18 53 27 64 S27 87 11 105',
  'M-8 28 C1 35 0 41 6 49 S16 63 8 80 S1 93 -6 97',
  'M111 -9 C91 6 78 20 87 34 S98 48 86 60 S79 80 95 103',
  'M105 -8 C84 7 73 21 82 35 S93 49 81 61 S75 81 90 104',
  'M100 -7 C81 6 67 21 77 36 S88 50 76 63 S70 84 84 104',
  'M108 35 C100 43 101 47 95 54 S86 67 93 79 S106 95 109 101',
];

const auroraReflections = [
  'M-15 31 C3 15 5 41 25 47 S52 39 72 51 S99 51 113 39',
  'M-15 47 C8 33 11 58 35 64 S62 53 80 65 S101 65 113 51',
  'M-15 70 C8 57 18 76 40 79 S71 70 88 79 S109 80 116 71',
];

/** Atmosphere behind the entire scroll, drawn at viewport size to limit the native SVG bitmap. */
export function LobbyBackdrop() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const dark = themeName === 'dark';
  const { ribbonA, ribbonB, ribbonC } = colors.sky;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="lobby-backdrop"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`lobbyEdges${id}`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={dark ? ribbonA : ribbonC} stopOpacity={dark ? 0.16 : 0.24} />
            <Stop offset="0.22" stopColor={dark ? ribbonA : ribbonC} stopOpacity={0.04} />
            <Stop offset="0.47" stopColor={ribbonB} stopOpacity={0} />
            <Stop offset="0.77" stopColor={ribbonB} stopOpacity={0.05} />
            <Stop offset="1" stopColor={ribbonB} stopOpacity={dark ? 0.22 : 0.38} />
          </LinearGradient>
          <RadialGradient id={`lobbyBasin${id}`} cx="0.66" cy="0.47" rx="0.72" ry="0.64">
            <Stop offset="0" stopColor={dark ? colors.sky.mid : colors.sky.star} stopOpacity={dark ? 0.62 : 0.3} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id={`lobbyTrace${id}`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={dark ? ribbonA : ribbonC} stopOpacity={dark ? 0.11 : 0.24} />
            <Stop offset="0.2" stopColor={dark ? ribbonA : ribbonC} stopOpacity={dark ? 0.032 : 0.14} />
            <Stop offset="0.5" stopColor={ribbonB} stopOpacity={0.01} />
            <Stop offset="0.8" stopColor={dark ? ribbonB : ribbonC} stopOpacity={dark ? 0.06 : 0.14} />
            <Stop offset="1" stopColor={dark ? ribbonB : ribbonC} stopOpacity={dark ? 0.15 : 0.20} />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="100" fill={`url(#lobbyEdges${id})`} />
        <Rect width="100" height="100" fill={`url(#lobbyBasin${id})`} />
        {dark ? auroraReflections.map((path, i) => (
          <G key={path} opacity={1 - i * 0.2}>
            <Path d={path} stroke={`url(#lobbyTrace${id})`} strokeWidth={4} fill="none" />
            <Path d={path} stroke={`url(#lobbyTrace${id})`} strokeWidth={0.65} fill="none" />
          </G>
        )) : iceStrata.map((path, i) => (
          <G key={path}>
            <Path d={path} stroke={i % 2 === 0 ? ribbonA : ribbonB} strokeWidth={i % 2 === 0 ? 1.4 : 2.1} opacity={0.29} fill="none" />
            <Path d={path} stroke={`url(#lobbyTrace${id})`} strokeWidth={0.15} fill="none" />
          </G>
        ))}
      </Svg>
    </View>
  );
}
