import { useId, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop, SvgXml } from 'react-native-svg';
import { Txt } from '@/components/ui';
import { Lights, Snow, Stars } from '@/components/Weather';
import { scatter, useWeather } from '@/lib/weather';
import { APP_NAME, colors, space, themeName } from '@/theme';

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
export function Logo(props: { size?: number; color?: string }) {
  const size = props.size ?? 36;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <LogoMark size={size} />
      <Txt style={[{ fontSize: size * 0.62, fontWeight: '800', letterSpacing: -0.4 }, props.color ? { color: props.color } : null]}>{APP_NAME}</Txt>
    </View>
  );
}

const STARS: readonly (readonly [number, number, number, number])[] = [
  [6, 7, 0.45, 0.9], [14, 19, 0.3, 0.6], [23, 5, 0.35, 0.7], [31, 13, 0.25, 0.5], [39, 4, 0.4, 0.8], [47, 16, 0.3, 0.55],
  [55, 8, 0.35, 0.75], [63, 3, 0.3, 0.6], [71, 12, 0.45, 0.9], [79, 6, 0.3, 0.6], [88, 15, 0.35, 0.7], [95, 5, 0.4, 0.8],
];
// Overlapping faces rise on either side, leaving a snowy saddle behind the page title.
const iceFaces = [
  'M0 4 L20 1 L29 19 L46 26 L38 42 L13 50 L0 41 Z',
  'M0 18 L15 23 L27 18 L36 32 L22 48 L0 59 Z',
  'M100 0 L85 4 L66 11 L72 29 L62 42 L84 48 L100 37 Z',
  'M100 13 L86 15 L77 23 L74 42 L96 45 L100 42 Z',
  'M0 35 L15 31 L30 37 L50 39 L66 34 L80 41 L100 33 L100 67 L0 67 Z',
];

const iceCreases = [
  'M19 1 L24 16 L16 27 L23 36 L13 50 M24 16 L31 25 L45 26',
  'M87 3 L84 14 L74 22 L72 37 L62 42 M74 22 L84 27 L100 23',
  'M0 35 Q13 30 24 35 T48 38 T74 38 T100 33',
  'M0 39 Q14 34 24 39 T49 42 T75 42 T100 37',
  'M0 43 Q14 38 25 43 T50 46 T76 45 T100 42',
];

const frostGrain = Array.from({ length: 168 }, (_, i) => {
  const x = scatter(i, 14) * 100;
  const y = scatter(i, 15) * 52;
  const length = 0.07 + scatter(i, 16) * 0.28;
  return `M${x.toFixed(2)} ${y.toFixed(2)}h${length.toFixed(2)}`;
}).join(' ');

/** The same polar landscape greets players on the welcome screen and in the lobby. */
export function Sky(props: { height?: number; through?: boolean }) {
  const height = props.height ?? 230;
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { top, mid, ribbonA, ribbonB, ribbonC, star } = colors.sky;
  const dark = themeName === 'dark';
  // The weather: the lights shift and the stars twinkle in the dark theme, snow falls in the light one.
  const moving = useWeather();
  const [width, setWidth] = useState(0);
  return (
    <View
      pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height={height} viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`skyBase${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} stopOpacity={dark ? 0.88 : 0.78} />
            <Stop offset="0.38" stopColor={mid} stopOpacity={dark ? 0.68 : 0.64} />
            <Stop offset="1" stopColor={mid} stopOpacity={0} />
          </LinearGradient>
          <RadialGradient id={`skyGlow${id}`} cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor={dark ? ribbonA : star} stopOpacity={dark ? 0.18 : 0.92} />
            <Stop offset="1" stopColor={dark ? ribbonA : star} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id={`iceFace${id}`} x1="0.15" y1="0" x2="0.76" y2="1">
            <Stop offset="0" stopColor={ribbonA} stopOpacity={0.95} />
            <Stop offset="0.44" stopColor={ribbonB} stopOpacity={0.64} />
            <Stop offset="0.75" stopColor={ribbonC} stopOpacity={0.48} />
            <Stop offset="1" stopColor={ribbonB} stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id={`iceFrost${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.05" stopColor={ribbonA} stopOpacity={0} />
            <Stop offset="0.42" stopColor={ribbonA} stopOpacity={0.66} />
            <Stop offset="0.7" stopColor={ribbonA} stopOpacity={0.42} />
            <Stop offset="1" stopColor={ribbonA} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="100" fill={`url(#skyBase${id})`} />
        {dark ? (
          <>
            {STARS.map(([x, y, r, o]) => <Circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={star} opacity={o * 0.7} />)}
            <Ellipse cx="55" cy="29" rx="57" ry="34" fill={`url(#skyGlow${id})`} />
          </>
        ) : (
          <>
            {iceFaces.map((path, i) => (
              <Path key={path} d={path} fill={`url(#${i % 2 === 0 ? 'iceFace' : 'iceFrost'}${id})`} opacity={i < 4 ? 0.82 : 0.64} />
            ))}
            {iceCreases.map((path, i) => (
              <G key={path} opacity={i < 2 ? 0.43 : 0.21}>
                <Path d={path} fill="none" stroke={ribbonC} strokeWidth="0.14" />
                <Path d={path} fill="none" stroke={ribbonA} strokeWidth="0.2" transform="translate(0 0.45)" />
              </G>
            ))}
            <Ellipse cx="65" cy="18" rx="43" ry="34" fill={`url(#skyGlow${id})`} />
            <Path d={frostGrain} stroke={ribbonA} strokeWidth="0.14" strokeLinecap="round" opacity={0.46} />
          </>
        )}
      </Svg>
      {dark ? <Lights moving={moving} /> : null}
      <Svg width="100%" height={height} viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: 'absolute', left: 0, top: 0 }}>
        <Defs>
          <LinearGradient id={`skyFade${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.bg} stopOpacity={0} />
            <Stop offset="0.48" stopColor={colors.bg} stopOpacity={props.through ? 0.24 : 0.48} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={props.through ? 0 : 1} />
          </LinearGradient>
        </Defs>
        <Rect y={dark ? 28 : 31} width="100" height={dark ? 72 : 69} fill={`url(#skyFade${id})`} />
      </Svg>
      {moving && dark ? <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: height * 0.45 }}><Stars width={width} /></View> : null}
      {/* With `through`, the snow belongs to the layer that runs down the whole screen, so none is drawn here. */}
      {moving && !dark && !props.through ? <Snow width={width} height={height} melt /> : null}
    </View>
  );
}
