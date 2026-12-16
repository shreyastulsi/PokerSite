import { useId } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '@/theme';

const ice = require('../../assets/images/blue-crevasse.webp');

/** A still, viewport-sized ice texture behind the scroll and separate from the animated snow. */
export function CrevasseBackdrop() {
  const { width, height } = useWindowDimensions();
  const veil = `iceVeil${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.backdrop]} testID="blue-crevasse-backdrop">
      <Image source={ice} style={StyleSheet.absoluteFill} contentFit={width / height < 0.65 ? 'fill' : 'cover'} />
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={veil} x1="0" x2="1" y1="0" y2="0">
            <Stop offset="0" stopColor={colors.bg} stopOpacity={0.23} />
            <Stop offset="0.045" stopColor={colors.bg} stopOpacity={0.68} />
            <Stop offset="0.16" stopColor={colors.bg} stopOpacity={0.65} />
            <Stop offset="0.41" stopColor={colors.bg} stopOpacity={0.2} />
            <Stop offset="0.62" stopColor={colors.bg} stopOpacity={0.2} />
            <Stop offset="0.94" stopColor={colors.bg} stopOpacity={0.68} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={0.34} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${veil})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: colors.bg, overflow: 'hidden' },
});
