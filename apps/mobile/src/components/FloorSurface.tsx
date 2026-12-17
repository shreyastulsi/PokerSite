import { memo, useId } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors, themeName } from '@/theme';
import { MountainHorizon } from './MountainHorizon';

const dark = themeName === 'dark';
type Motion = Animated.Value | Animated.AnimatedInterpolation<number>;
export const FloorSurface = memo(function FloorSurface({
  blind,
  width,
  height,
  shore = height * 0.15,
  drift,
  rise,
}: {
  blind: number;
  width: number;
  height: number;
  shore?: number;
  drift?: Motion;
  rise?: Motion;
}) {
  const id = 'ice' + useId().replace(/[^a-z0-9]/gi, '');
  const ice = blind >= 500;
  const transform = (side: number, up: number) => [
    { translateX: drift ? Animated.multiply(drift, -width * side) : 0 },
    { translateY: rise ? Animated.multiply(rise, shore * up) : 0 },
  ];
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
    >
      <Animated.View
        style={{
          position: 'absolute',
          width: width * 1.12,
          left: -width * 0.06,
          height: shore,
          transform: transform(0.046, 0.12),
        }}
      >
        <MountainHorizon blind={blind} foreground={false} />
      </Animated.View>
      <Animated.View
        style={{
          position: 'absolute',
          width: width * 1.25,
          left: -width * 0.125,
          height: shore,
          transform: transform(0.115, 0.34),
        }}
      >
        <MountainHorizon blind={blind} foreground />
      </Animated.View>
      <Animated.View
        style={{
          position: 'absolute',
          top: shore - 1,
          width: width * 1.5,
          left: -width * 0.25,
          height,
          transform: transform(0.22, 0.34),
        }}
      >
        <Svg width="100%" height="100%" viewBox="0 0 400 500" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={colors.bg} />
              <Stop offset="35%" stopColor={dark ? '#244476' : '#A4DAEF'} stopOpacity={0.4} />
              <Stop offset="79%" stopColor={dark ? '#245B83' : '#96D6ED'} stopOpacity={ice ? 0.42 : 0.16} />
              <Stop offset="100%" stopColor={colors.bg} stopOpacity={0.5} />
            </LinearGradient>
          </Defs>
          <Rect width="400" height="500" fill={'url(#' + id + ')'} />
          <Path
            fill={dark ? '#9DEBFF' : '#FFFFFF'}
            opacity={dark ? 0.055 : 0.27}
            d="M0 37L285 0H130L0 16ZM400 113L0 200V208L400 129ZM0 351L400 292V260L0 346ZM400 411L90 500H168L400 421Z"
          />
          {ice && (
            <Path
              fill="none"
              stroke={dark ? '#93E4FB' : '#FFF'}
              strokeWidth={1.6}
              opacity={dark ? 0.12 : 0.56}
              d="M0 268L88 205 118 211 166 166 175 127M118 211L144 227 155 268M400 400L321 312 291 306 250 279M321 312L304 241 314 184"
            />
          )}
        </Svg>
      </Animated.View>
    </View>
  );
});
