import { memo, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors, themeName } from '@/theme';
import { MountainHorizon } from './MountainHorizon';

const dark = themeName === 'dark';

// The home sky and its weather show through the ice. The skyline stays
// shallow, leaving the full viewport available for tables and paging.
export const FloorSurface = memo(function FloorSurface({
  blind,
  width,
  height,
}: {
  blind: number;
  width: number;
  height: number;
}) {
  const id = 'ice' + useId().replace(/[^a-z0-9]/gi, '');
  const shore = Math.round(Math.min(height * (dark ? 0.135 : 0.12), width * (dark ? 0.21 : 0.19)));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <MountainHorizon height={shore} reverse={[20, 100, 500].includes(blind)} />
      <Svg width={width} height={height - shore} viewBox="0 0 400 500" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="100%">
            <Stop offset="0" stopColor={colors.bg} />
            <Stop offset="0.32" stopColor={dark ? '#244476' : '#9ED7ED'} stopOpacity="0.27" />
            <Stop offset="0.8" stopColor={dark ? '#245B83' : '#96D6ED'} stopOpacity={blind >= 200 ? 0.32 : 0.15} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity="0.4" />
          </LinearGradient>
        </Defs>
        <Rect width="400" height="500" fill={'url(#' + id + ')'} />
        <Path
          fill={dark ? '#9DEBFF' : '#FFFFFF'}
          opacity={dark ? 0.045 : 0.24}
          d="M0 37L285 0H130L0 16ZM400 113L0 200V208L400 129ZM0 351L400 292V260L0 346ZM400 411L90 500H168L400 421Z"
        />
      </Svg>
    </View>
  );
});

// A ridge crosses the viewport at the join between two consecutive stakes.
// It is transparent at rest and never takes space away from a game.
export const Crossing = memo(function Crossing() {
  const id = 'ridge' + useId().replace(/[^a-z0-9]/gi, '');
  return (
    <Svg viewBox="0 0 400 150" width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="100%">
          <Stop offset="0" stopColor={dark ? '#20284D' : '#EEF9FF'} />
          <Stop offset="0.63" stopColor={dark ? '#214873' : '#A8D7ED'} />
          <Stop offset="1" stopColor={dark ? '#102142' : '#A8D7ED'} stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Path fill={'url(#' + id + ')'} d="M0 70 72 23 115 58 182 3 240 56 298 19 363 66 400 41V150H0Z" />
      <Path
        fill={dark ? colors.positive : 'white'}
        d="M40 44 72 23 102 47 80 38 73 44 65 35ZM130 46 182 3 230 47 197 29 192 41 173 23ZM260 44 298 19 334 46 307 34 299 42 291 31Z"
      />
    </Svg>
  );
});
