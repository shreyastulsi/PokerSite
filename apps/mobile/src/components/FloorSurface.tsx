import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { themeName } from '@/theme';

const night = themeName === 'dark';
export const room = {
  night,
  paper: night ? '#0D2030' : '#FFFFFF',
  ink: night ? '#F1F8FF' : '#0C3551',
  muted: night ? '#BAD2DE' : '#3B6078',
  accent: night ? '#B4E6E0' : '#0C435E',
  contrast: night ? '#092D3B' : '#FFFFFF',
  pale: night ? '#203649' : '#EAF0F4',
  edge: night ? '#38556A' : '#D3E1E9',
  gold: night ? '#FFE4B8' : '#AB641E',
};

export function FloorSurface() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 400 540" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={'ice' + id} x1="0" x2="0.25" y1="0" y2="1">
            <Stop offset="0" stopColor={night ? '#22394B' : '#DAE9F3'} />
            <Stop offset="0.42" stopColor={night ? '#2D4759' : '#F0F8FC'} />
            <Stop offset="1" stopColor={night ? '#122432' : '#FAFCFD'} />
          </LinearGradient>
        </Defs>
        <Rect width="400" height="540" fill={'url(#ice' + id + ')'} />
        <Path d="M211 0H350L18 540H0V350Z" fill="white" opacity={night ? 0.025 : 0.45} />
        {Array.from({ length: 16 }, (_, i) => (
          <Path key={i} d={'M0 ' + i * 34 + 'h400'} stroke={room.ink} strokeWidth={0.5} opacity={0.045} />
        ))}
      </Svg>
    </View>
  );
}
