import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop, SvgXml } from 'react-native-svg';
import { Txt } from '@/components/ui';
import { APP_NAME, colors, space } from '@/theme';

/** The mark: an ice-shard spade under an aurora. The same drawing as assets/images/logo.svg, which the app icons are made from. */
const MARK = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 64\"><defs>\n<linearGradient id=\"pp-sky\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#11406A\"/><stop offset=\"0.55\" stop-color=\"#0A2238\"/><stop offset=\"1\" stop-color=\"#06101A\"/></linearGradient>\n<linearGradient id=\"pp-aur\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#3FE0B0\" stop-opacity=\"0\"/><stop offset=\"0.3\" stop-color=\"#3FE0B0\" stop-opacity=\"0.95\"/><stop offset=\"0.72\" stop-color=\"#56B6F2\" stop-opacity=\"0.85\"/><stop offset=\"1\" stop-color=\"#56B6F2\" stop-opacity=\"0\"/></linearGradient>\n<clipPath id=\"pp-spade\"><path d=\"M32 11 C32 11 13 27 13 38.5 C13 45.5 18.2 50 24 50 C27.2 50 29.8 48.7 31.1 46.4 C30.7 50.4 28.8 53.4 25.6 55 L38.4 55 C35.2 53.4 33.3 50.4 32.9 46.4 C34.2 48.7 36.8 50 40 50 C45.8 50 51 45.5 51 38.5 C51 27 32 11 32 11 Z\"/></clipPath>\n<clipPath id=\"pp-badge\"><rect width=\"64\" height=\"64\" rx=\"14\"/></clipPath>\n</defs><g clip-path=\"url(#pp-badge)\"><rect width=\"64\" height=\"64\" fill=\"url(#pp-sky)\"/>\n<path d=\"M-4 20 C10 6 24 24 38 11 S60 8 70 2 L70 13 C60 19 50 15 39 22 S14 31 -4 31 Z\" fill=\"url(#pp-aur)\" opacity=\"0.9\"/>\n<path d=\"M-4 29 C12 19 27 34 43 23 S62 20 70 16 L70 22 C60 27 51 26 43 30 S14 40 -4 38 Z\" fill=\"url(#pp-aur)\" opacity=\"0.4\"/>\n<circle cx=\"10\" cy=\"9\" r=\"0.7\" fill=\"#EAF4FB\"/><circle cx=\"52\" cy=\"7\" r=\"0.8\" fill=\"#EAF4FB\"/><circle cx=\"57\" cy=\"30\" r=\"0.6\" fill=\"#EAF4FB\" opacity=\"0.8\"/><circle cx=\"7\" cy=\"44\" r=\"0.6\" fill=\"#EAF4FB\" opacity=\"0.7\"/><circle cx=\"22\" cy=\"5\" r=\"0.5\" fill=\"#EAF4FB\" opacity=\"0.8\"/><path d=\"M32 11 C32 11 13 27 13 38.5 C13 45.5 18.2 50 24 50 C27.2 50 29.8 48.7 31.1 46.4 C30.7 50.4 28.8 53.4 25.6 55 L38.4 55 C35.2 53.4 33.3 50.4 32.9 46.4 C34.2 48.7 36.8 50 40 50 C45.8 50 51 45.5 51 38.5 C51 27 32 11 32 11 Z\" fill=\"#F7FAFD\"/>\n<g clip-path=\"url(#pp-spade)\">\n<path d=\"M32 8 L32 58 L56 58 L56 8 Z\" fill=\"#D5E9F9\"/>\n<path d=\"M32 11 L32 37 L43.5 31.5 Z\" fill=\"#E9F4FC\"/>\n<path d=\"M8 42 L32 37 L56 42 L56 60 L8 60 Z\" fill=\"#A9D0EF\" opacity=\"0.75\"/>\n<path d=\"M32 37 L56 42 L56 60 L32 60 Z\" fill=\"#7FB6E3\" opacity=\"0.6\"/>\n</g></g></svg>";

export function LogoMark(props: { size?: number }) {
  const size = props.size ?? 36;
  return <SvgXml xml={MARK} width={size} height={size} accessibilityLabel={`${APP_NAME} logo`} />;
}

/** The mark with the name beside it. */
export function Logo(props: { size?: number }) {
  const size = props.size ?? 36;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <LogoMark size={size} />
      <Txt style={{ fontSize: size * 0.62, fontWeight: '800', letterSpacing: -0.4 }}>{APP_NAME}</Txt>
    </View>
  );
}

/**
 * The glow behind the top of the home and welcome screens: a polar night with an
 * aurora ribbon in the dark theme, a pale horizon in the light one. Decoration only.
 */
export function Sky(props: { height?: number }) {
  const height = props.height ?? 230;
  const { top, mid, ribbonA, ribbonB } = colors.sky;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height={height} viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="sky-fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} stopOpacity={1} />
            <Stop offset="0.55" stopColor={mid} stopOpacity={0.7} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id="sky-ribbon" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={ribbonA} stopOpacity={0} />
            <Stop offset="0.3" stopColor={ribbonA} stopOpacity={0.55} />
            <Stop offset="0.75" stopColor={ribbonB} stopOpacity={0.45} />
            <Stop offset="1" stopColor={ribbonB} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#sky-fade)" />
        <Path d="M0 30 C20 8 38 44 60 20 S90 14 100 6 L100 26 C88 36 74 28 60 40 S22 56 0 54 Z" fill="url(#sky-ribbon)" opacity={0.55} />
        <Path d="M0 50 C22 34 42 60 66 42 S92 38 100 30 L100 40 C88 48 76 46 64 54 S22 70 0 66 Z" fill="url(#sky-ribbon)" opacity={0.28} />
      </Svg>
    </View>
  );
}
