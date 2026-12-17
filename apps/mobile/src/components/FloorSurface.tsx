import { memo, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { themeName } from '@/theme';

const dark = themeName === 'dark';
const panorama = dark
  ? require('../../assets/images/floor/night.webp')
  : require('../../assets/images/floor/day.webp');
const landmarks: Record<number, number> = {
  10: 0.073,
  20: 0.192,
  50: 0.318,
  100: 0.442,
  200: 0.608,
  500: 0.765,
  1000: 0.925,
};

// Both panoramas share the same shoreline. Fit the mountains above the
// far rail and carry the ice down to the controls without reserving a header.
export const FloorSurface = memo(function FloorSurface({
  blind,
  width,
  height,
}: {
  blind: number;
  width: number;
  height: number;
}) {
  const id = 'lake' + useId().replace(/[^a-z0-9]/gi, '');
  const shore = Math.round(Math.min(height * 0.172, width * 0.27));
  const horizon = 0.302;
  const span = Math.max(width, Math.round((shore / horizon) * 3.5));
  const left = Math.round(Math.max(width - span, Math.min(0, width / 2 - (landmarks[blind] ?? 0.925) * span)));
  const lake = (height - shore) / (1 - horizon);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={{ height: shore, overflow: 'hidden' }}>
        <Image source={panorama} contentFit="fill" style={{ width: span, height: shore / horizon, left }} />
      </View>
      <View style={{ height: height - shore, overflow: 'hidden' }}>
        <Image
          source={panorama}
          contentFit="fill"
          style={{ position: 'absolute', left, width: span, height: lake, bottom: 0 }}
        />
      </View>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="100%">
            <Stop offset="0" stopColor="#D8F8FF" stopOpacity="0" />
            <Stop offset="0.76" stopColor={dark ? '#032634' : '#CDEFFE'} stopOpacity={dark ? 0.11 : 0.04} />
            <Stop offset="1" stopColor={dark ? '#031629' : '#D9F5FF'} stopOpacity="0.94" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={'url(#' + id + ')'} />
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
          <Stop offset="0" stopColor={dark ? '#4583A3' : '#EEF9FF'} />
          <Stop offset="0.63" stopColor={dark ? '#214873' : '#A8D7ED'} />
          <Stop offset="1" stopColor={dark ? '#102142' : '#A8D7ED'} stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Path fill={'url(#' + id + ')'} d="M0 70 72 23 115 58 182 3 240 56 298 19 363 66 400 41V150H0Z" />
      <Path
        fill={dark ? '#9BE1FC' : 'white'}
        d="M40 44 72 23 102 47 80 38 73 44 65 35ZM130 46 182 3 230 47 197 29 192 41 173 23ZM260 44 298 19 334 46 307 34 299 42 291 31Z"
      />
    </Svg>
  );
});

export function RidgeMark() {
  return (
    <Svg width={42} height={14} viewBox="0 0 42 14">
      <Path
        d="M1 12 10 5 14 8 21 1 28 8 32 5 41 12M10 12 17 6 21 9 24 6 32 12"
        fill="none"
        stroke="#F0CF91"
        strokeWidth="1.4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </Svg>
  );
}
