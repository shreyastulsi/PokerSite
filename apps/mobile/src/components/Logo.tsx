import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop, SvgXml } from 'react-native-svg';
import { Txt } from '@/components/ui';
import { APP_NAME, colors, space } from '@/theme';

/**
 * The mark: the polar bear mascot (the one in Bear.tsx, with a spade for a nose) looking over its two hole cards,
 * under an aurora. Our own drawing. The same art as assets/images/logo.svg, which the app icons are made from.
 */
const MARK = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 64\"><defs><linearGradient id=\"pp-sky\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#11406A\"/><stop offset=\"0.55\" stop-color=\"#0A2238\"/><stop offset=\"1\" stop-color=\"#06101A\"/></linearGradient>\n<linearGradient id=\"pp-aur\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#3FE0B0\" stop-opacity=\"0\"/><stop offset=\"0.3\" stop-color=\"#3FE0B0\" stop-opacity=\"0.95\"/><stop offset=\"0.72\" stop-color=\"#56B6F2\" stop-opacity=\"0.85\"/><stop offset=\"1\" stop-color=\"#56B6F2\" stop-opacity=\"0\"/></linearGradient><linearGradient id=\"pp-card\" x1=\"0\" y1=\"-13.5\" x2=\"0\" y2=\"13.5\" gradientUnits=\"userSpaceOnUse\"><stop offset=\"0\" stop-color=\"#4BA9EE\"/><stop offset=\"1\" stop-color=\"#1F6FBE\"/></linearGradient>\n<clipPath id=\"pp-badge\"><rect width=\"64\" height=\"64\" rx=\"14\"/></clipPath></defs><g clip-path=\"url(#pp-badge)\"><rect width=\"64\" height=\"64\" fill=\"url(#pp-sky)\"/>\n<path d=\"M-4 20 C10 6 24 24 38 11 S60 8 70 2 L70 13 C60 19 50 15 39 22 S14 31 -4 31 Z\" fill=\"url(#pp-aur)\" opacity=\"0.72\"/>\n<path d=\"M-4 29 C12 19 27 34 43 23 S62 20 70 16 L70 22 C60 27 51 26 43 30 S14 40 -4 38 Z\" fill=\"url(#pp-aur)\" opacity=\"0.3\"/>\n<circle cx=\"6\" cy=\"8\" r=\"0.7\" fill=\"#EAF4FB\"/><circle cx=\"56.5\" cy=\"5.5\" r=\"0.8\" fill=\"#EAF4FB\"/><circle cx=\"58.5\" cy=\"31\" r=\"0.6\" fill=\"#EAF4FB\" opacity=\"0.8\"/><circle cx=\"5\" cy=\"34\" r=\"0.6\" fill=\"#EAF4FB\" opacity=\"0.7\"/><circle cx=\"27\" cy=\"3.6\" r=\"0.5\" fill=\"#EAF4FB\" opacity=\"0.8\"/><circle cx=\"16.2\" cy=\"12.6\" r=\"6.6\" fill=\"#F7FBFE\"/><circle cx=\"47.8\" cy=\"12.6\" r=\"6.6\" fill=\"#F7FBFE\"/>\n<circle cx=\"16.7\" cy=\"13.2\" r=\"3.2\" fill=\"#B9D5EC\"/><circle cx=\"47.3\" cy=\"13.2\" r=\"3.2\" fill=\"#B9D5EC\"/>\n<ellipse cx=\"32\" cy=\"25.2\" rx=\"20.5\" ry=\"17.6\" fill=\"#F7FBFE\"/>\n<path d=\"M11.7 26.6 C13 37.4 21.5 42.8 32 42.8 C42.5 42.8 51 37.4 52.3 26.6 C50 34 42.5 38 32 38 C21.5 38 14 34 11.7 26.6 Z\" fill=\"#DDEBF7\"/>\n<ellipse cx=\"32\" cy=\"32\" rx=\"9.8\" ry=\"7.4\" fill=\"#EAF3FB\"/>\n<path transform=\"translate(32 30.4) scale(0.29) translate(-32 -33)\" d=\"M32 11 C32 11 13 27 13 38.5 C13 45.5 18.2 50 24 50 C27.2 50 29.8 48.7 31.1 46.4 C30.7 50.4 28.8 53.4 25.6 55 L38.4 55 C35.2 53.4 33.3 50.4 32.9 46.4 C34.2 48.7 36.8 50 40 50 C45.8 50 51 45.5 51 38.5 C51 27 32 11 32 11 Z\" fill=\"#10263A\"/>\n<circle cx=\"23\" cy=\"21.8\" r=\"2.4\" fill=\"#10263A\"/><circle cx=\"41\" cy=\"21.8\" r=\"2.4\" fill=\"#10263A\"/>\n<circle cx=\"23.8\" cy=\"21\" r=\"0.75\" fill=\"#FFF\"/><circle cx=\"41.8\" cy=\"21\" r=\"0.75\" fill=\"#FFF\"/>\n<g transform=\"translate(23.2 53.4) rotate(-11)\"><rect x=\"-10\" y=\"-13.5\" width=\"20\" height=\"80\" rx=\"2.8\" fill=\"url(#pp-card)\" stroke=\"#EAF4FB\" stroke-width=\"1.4\"/><path transform=\"translate(0 -3.4) scale(0.27) translate(-32 -33)\" d=\"M32 11 C32 11 13 27 13 38.5 C13 45.5 18.2 50 24 50 C27.2 50 29.8 48.7 31.1 46.4 C30.7 50.4 28.8 53.4 25.6 55 L38.4 55 C35.2 53.4 33.3 50.4 32.9 46.4 C34.2 48.7 36.8 50 40 50 C45.8 50 51 45.5 51 38.5 C51 27 32 11 32 11 Z\" fill=\"#F7FBFE\"/></g><g transform=\"translate(40.8 53.4) rotate(11)\"><rect x=\"-10\" y=\"-13.5\" width=\"20\" height=\"80\" rx=\"2.8\" fill=\"url(#pp-card)\" stroke=\"#EAF4FB\" stroke-width=\"1.4\"/><path transform=\"translate(0 -3.4) scale(0.27) translate(-32 -33)\" d=\"M32 11 C32 11 13 27 13 38.5 C13 45.5 18.2 50 24 50 C27.2 50 29.8 48.7 31.1 46.4 C30.7 50.4 28.8 53.4 25.6 55 L38.4 55 C35.2 53.4 33.3 50.4 32.9 46.4 C34.2 48.7 36.8 50 40 50 C45.8 50 51 45.5 51 38.5 C51 27 32 11 32 11 Z\" fill=\"#F7FBFE\"/></g>\n<g transform=\"translate(11.6 44.8) rotate(-11)\"><ellipse cx=\"0\" cy=\"0\" rx=\"5.4\" ry=\"3.7\" fill=\"#F7FBFE\" stroke=\"#C3DAEE\" stroke-width=\"0.8\"/><path d=\"M-2.1 -1.9 L-2.1 0.5\" stroke=\"#B9D5EC\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M0 -1.9 L0 0.5\" stroke=\"#B9D5EC\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M2.1 -1.9 L2.1 0.5\" stroke=\"#B9D5EC\" stroke-width=\"0.8\" stroke-linecap=\"round\"/></g><g transform=\"translate(52.4 44.8) rotate(11)\"><ellipse cx=\"0\" cy=\"0\" rx=\"5.4\" ry=\"3.7\" fill=\"#F7FBFE\" stroke=\"#C3DAEE\" stroke-width=\"0.8\"/><path d=\"M-2.1 -1.9 L-2.1 0.5\" stroke=\"#B9D5EC\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M0 -1.9 L0 0.5\" stroke=\"#B9D5EC\" stroke-width=\"0.8\" stroke-linecap=\"round\"/><path d=\"M2.1 -1.9 L2.1 0.5\" stroke=\"#B9D5EC\" stroke-width=\"0.8\" stroke-linecap=\"round\"/></g></g></svg>";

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
