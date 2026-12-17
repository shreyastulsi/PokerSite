import { View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { colors, themeName } from '@/theme';

// A single shallow strip in the scroll content keeps the skyline clear of
// search, table names and actions on short phones and at large text sizes.
export function MountainHorizon() {
  const night = themeName === 'dark';
  const snow = night ? '#BBDEFF' : '#FFFFFF';
  const light = night ? '#567DBD' : '#96CFE9';
  const shade = night ? '#313D80' : '#62A9D0';
  const pine = night ? '#0C2144' : '#397E9E';
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: 84, marginHorizontal: -16, marginTop: 2 }}
    >
      <Svg viewBox="0 0 400 84" width="100%" height="100%" preserveAspectRatio="none">
        <Circle cx="286" cy="31" r="24" fill={night ? '#B7ECFF' : '#FFF0BE'} opacity=".19" />
        <Circle cx="286" cy="31" r="15" fill={night ? '#DEF5FF' : '#FFE4A0'} />
        <Path
          fill={night ? '#42518D' : '#B0DCF1'}
          d="M0 49L53 21 94 43 151 29 175 40 211 16 231 32 245 25 285 45 342 27 400 48V84H0Z"
        />
        <Path fill={light} d="M-12 68L35 32 52 41 102 7Q106 4 110 8L153 45 169 34 221 68Z" />
        <Path fill={shade} d="M105 6L153 45 169 34 221 68H67L111 40 98 33 115 27Z" />
        <Path fill={snow} d="M67 31L102 7Q106 4 110 8L137 31 118 25 116 35 102 22 90 33 91 24Z" />
        <Path fill={light} d="M180 76L246 32 261 42 311 13Q314 11 318 14L365 51 380 37 410 65V84H180Z" />
        <Path fill={shade} d="M314 12L365 51 380 37 410 65V84H272L326 47 310 37 324 32Z" />
        <Path fill={snow} d="M279 32L311 13Q314 11 318 14L347 37 328 29 325 36 310 25 303 33 299 27Z" />
        <Path fill={night ? '#202F65' : '#BEDFEF'} d="M0 37Q101 36 185 65Q284 71 400 41V84H0Z" />
        <G transform="translate(242 46)">
          <Rect x="4" y="7" width="24" height="12" fill={pine} />
          <Path d="M0 8 L10 0 H24 L32 8Z" fill={snow} />
          <Path d="M2 8L10 1 17 8Z" fill={pine} />
          <Path d="M8 10h4v7H8z M18 10h3v4h-3z M23 10h3v4h-3z" fill="#FFCA70" />
        </G>
        {[
          [5, 63, 1.25],
          [30, 70, 1.05],
          [49, 68, 0.63],
          [78, 70, 0.82],
          [91, 69, 0.55],
          [221, 68, 0.52],
          [234, 68, 0.74],
          [277, 65, 0.66],
          [329, 68, 0.58],
          [351, 64, 0.96],
          [367, 62, 0.68],
          [392, 67, 1.35],
        ].map(([x, y, s]) => (
          <G key={x} transform={`translate(${x} ${y}) scale(${s})`}>
            <Path fill={pine} d="M0 -35L-8 -19H-5L-11 -10H-7L-14 0H14L7 -10H11L5 -19H8Z" />
            <Path fill={snow} d="M0 -35L-6 -23L0 -26 6 -23Z" />
          </G>
        ))}
        <Path fill={colors.bg} d="M0 54Q78 69 149 65T273 62Q335 66 400 53V84H0Z" />
      </Svg>
    </View>
  );
}
