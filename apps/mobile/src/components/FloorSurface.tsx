import { useId, useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Image } from 'expo-image';
import { themeName } from '@/theme';
import { useWeather } from '@/lib/weather';
import { Snow } from './Weather';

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

const panorama = night ? require('../../assets/room/night.webp') : require('../../assets/room/day.webp');
const floorColor = night ? '#22394B' : '#DAE9F3';

// The price stays on the shaded left. The peak moves slightly as the player climbs.
export function RidgeBackdrop({ level, animate }: { level?: string; animate: boolean }) {
  const weather = useWeather();
  const { width } = useWindowDimensions();
  const altitude = Math.min(1, Math.max(0, Math.log2(Number(level?.split('/')[1] ?? 10) / 10) / 6.65));
  const [camera] = useState(() => new Animated.Value(altitude));
  useEffect(() => {
    if (!animate) {
      camera.setValue(altitude);
      return;
    }
    const climb = Animated.timing(camera, {
      toValue: altitude,
      duration: 400,
      useNativeDriver: Platform.OS !== 'web',
    });
    climb.start();
    return () => climb.stop();
  }, [altitude, camera, animate]);

  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: room.paper }]}
    >
      <Animated.View
        style={{
          position: 'absolute',
          width: '148%',
          left: '-30%',
          height: '138%',
          top: 0,
          transform: [
            { translateX: Animated.multiply(camera, -width * 0.028) },
            { scale: camera.interpolate({ inputRange: [0, 1], outputRange: [1, 1.2] }) },
          ],
        }}
      >
        <Image source={panorama} style={StyleSheet.absoluteFill} contentFit="fill" />
      </Animated.View>
      {animate && weather && <Snow width={width} height={122} layered count={23} />}
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={'sky' + id} x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0" stopColor={room.paper} />
            <Stop offset="0.22" stopColor={room.paper} stopOpacity={0.8} />
            <Stop offset="0.95" stopColor={room.paper} stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id={'price' + id} x1="0" x2="1" y1="0" y2="0">
            <Stop offset="0" stopColor={room.paper} />
            <Stop offset="0.27" stopColor={room.paper} stopOpacity={0.86} />
            <Stop offset="0.8" stopColor={room.paper} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={'url(#sky' + id + ')'} />
        <Rect width="100%" height="100%" fill={'url(#price' + id + ')'} />
      </Svg>
    </View>
  );
}

export function FloorSurface() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 400 540" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={'ice' + id} x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0.26" stopColor={floorColor} />
            <Stop offset="0.53" stopColor={night ? '#2D4759' : '#F0F8FC'} />
            <Stop offset="1" stopColor={night ? '#122432' : '#FAFCFD'} />
          </LinearGradient>
        </Defs>
        <Rect width="400" height="540" fill={'url(#ice' + id + ')'} />
        <Path d="M210 141L18 540H0V350Z" fill="white" opacity={night ? 0.025 : 0.45} />
        {Array.from({ length: 16 }, (_, i) => (
          <Path key={i} d={'M0 ' + i * 34 + 'h400'} stroke={room.ink} strokeWidth={0.5} opacity={0.045} />
        ))}
      </Svg>
    </View>
  );
}
