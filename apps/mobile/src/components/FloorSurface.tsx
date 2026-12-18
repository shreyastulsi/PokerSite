import { useId, useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Image } from 'expo-image';
import { themeName } from '@/theme';
import { useWeather } from '@/lib/weather';
import { Snow } from './Weather';
import { MountainBear } from './RidgeBear';

const night = themeName === 'dark';
export const room = {
  night,
  paper: night ? '#0A1A2B' : '#F8F7F3',
  ink: night ? '#F1F6FB' : '#191B1E',
  muted: night ? '#BED0DF' : '#454645',
  accent: night ? '#C9E4ED' : '#262522',
  contrast: night ? '#092D3B' : '#FFFFFF',
  pale: night ? '#203649' : '#F3F0E9',
  edge: night ? '#C9E5FF38' : '#83623454',
  gold: night ? '#FFE4B8' : '#885B1A',
};

const panorama = night ? require('../../assets/room/night.webp') : require('../../assets/room/day.webp');
const floorColor = night ? '#1B354A' : '#D7D8D7';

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
          // Crop to the middle pane so the window frames stay outside the header.
          width: '300%',
          left: '-122%',
          height: '196%',
          top: night ? -56 : -1,
          transform: [
            { translateX: Animated.multiply(camera, -width * 0.012) },
            { scale: camera.interpolate({ inputRange: [0, 1], outputRange: [1, 1.045] }) },
          ],
        }}
      >
        <Image source={panorama} style={StyleSheet.absoluteFill} contentFit="fill" />
      </Animated.View>
      {!night && <View style={[StyleSheet.absoluteFill, { backgroundColor: '#FFF4DC7D' }]} />}
      {animate && weather && <Snow width={width} height={150} layered count={15} />}
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={'sky' + id} x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset="0" stopColor={room.paper} />
            <Stop offset="0.16" stopColor={room.paper} stopOpacity={0.8} />
            <Stop offset="0.37" stopColor={room.paper} stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id={'price' + id} x1="0%" x2="100%" y1="0%" y2="0%">
            <Stop offset="0" stopColor={room.paper} />
            <Stop offset="0.27" stopColor={room.paper} stopOpacity={0.86} />
            <Stop offset="0.59" stopColor={room.paper} stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id={'blend' + id} x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset="0.56" stopColor={floorColor} stopOpacity={0} />
            <Stop offset="1" stopColor={floorColor} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={'url(#sky' + id + ')'} />
        <Rect width="100%" height="100%" fill={'url(#price' + id + ')'} />
        <Rect width="100%" height="100%" fill={'url(#blend' + id + ')'} />
      </Svg>
      <View
        style={{
          position: 'absolute',
          right: '3.5%',
          bottom: 44,
          width: Math.min(width * 0.35, 145),
          aspectRatio: 210 / 108,
        }}
      >
        <MountainBear />
      </View>
    </View>
  );
}

export function FloorSurface() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 400 540" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={'ice' + id} x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset="0" stopColor={floorColor} />
            <Stop offset="1" stopColor={night ? '#0E1E30' : '#F2F1ED'} />
          </LinearGradient>
        </Defs>
        <Rect width="400" height="540" fill={'url(#ice' + id + ')'} />
      </Svg>
    </View>
  );
}
