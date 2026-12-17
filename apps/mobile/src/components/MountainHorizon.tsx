import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors, themeName } from '@/theme';

// A separate, moonlit silhouette. Light comes from the valley, so the
// inward faces catch gold while the outer slopes stay in blue shadow.
function NightRange({ reverse }: { reverse: boolean }) {
  const id = 'moon' + useId().replace(/[^a-z0-9]/gi, '');
  const gold = colors.positive;
  return (
    <Svg viewBox="0 0 400 84" width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <RadialGradient id={id} cx=".5" cy=".5" rx=".5" ry=".5">
          <Stop offset="0" stopColor={gold} stopOpacity=".62" />
          <Stop offset=".48" stopColor="#F9A450" stopOpacity=".19" />
          <Stop offset="1" stopColor="#F9A450" stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id={id + 'face'} x1="0" y1="0" x2="0" y2="100%">
          <Stop offset="0" stopColor="#566998" />
          <Stop offset="1" stopColor="#101F43" />
        </LinearGradient>
        <LinearGradient id={id + 'glow'} x1="0" y1="0" x2="0" y2="100%">
          <Stop offset="0" stopColor="#FFF0C0" />
          <Stop offset=".44" stopColor="#F3BB62" />
          <Stop offset="1" stopColor="#845D59" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <G transform={reverse ? 'translate(400 0) scale(-1 1)' : undefined}>
        <Circle cx={235} cy={35} r={35} fill={'url(#' + id + ')'} />
        <Circle cx={235} cy={35} r={15} fill="#FFE3A2" />
        <Path
          fill="#FFDF90"
          d="M61 10l1.2 4 4 1.2-4 1.2-1.2 4-1.2-4-4-1.2 4-1.2Z M184 16l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z M363 6l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"
        />
        <Path
          fill="#384372"
          d="M0 31L22 39 49 25 74 46 129 25 146 35 165 21 203 47 221 39 230 45 260 32 277 39 305 22 353 50 400 17V84H0Z"
        />
        <Path
          fill={'url(#' + id + 'face)'}
          d="M0 39L34 23 54 41 78 35 116 3 137 26 145 23 177 48 192 44 214 63 257 44 278 21 292 28 317 7 339 33 353 28 399 55V84H0Z"
        />
        <Path
          fill="#111E40"
          d="M0 41L34 23 22 44 48 40 70 39 84 30 116 3 103 32 119 27 85 62 146 24 135 47 177 48 214 68H0Z M278 21L292 28 317 7 339 33 353 28 400 45V78H239L305 50 297 44 315 16 292 40Z"
        />
        <Path
          fill={'url(#' + id + 'glow)'}
          d="M83 31L116 3 137 26 145 23 178 49 144 29 147 35 130 27 140 40 116 17 105 28 111 14Z M230 61L264 35 278 21 291 29 277 26 278 32 265 39Z M273 53L317 7 337 31 317 15 306 32 304 26Z M15 34L34 23 56 43 33 29Z"
        />
        <Path fill={colors.bg} d="M0 45Q59 47 123 64T235 69Q287 64 344 55L400 34V84H0Z" />
        <Path
          fill={gold}
          opacity=".74"
          d="M118 63Q190 77 263 65Q188 80 118 63Z M182 77L244 74 224 77Z M207 80H234L217 81Z"
        />
        <G transform="translate(275 48)">
          <Circle cx="14" cy="10" r="23" fill={'url(#' + id + ')'} />
          <Path fill={colors.bg} d="M1 18V8L10 0H25L32 7V18Z" />
          <Path
            fill="#F9D388"
            d="M-2 10L10 0H25L33 8H18L10 2Z M5 11H8V15H5Z M11 11H14V15H11Z M20 11H23V15H20Z M26 11H29V15H26Z"
          />
        </G>
        {[
          [4, 56, 1.25],
          [18, 57, 0.86],
          [37, 59, 1.12],
          [54, 58, 0.64],
          [76, 64, 0.88],
          [92, 62, 0.56],
          [128, 69, 0.49],
          [263, 69, 0.55],
          [310, 64, 0.72],
          [322, 62, 1.05],
          [346, 59, 0.74],
          [365, 58, 1.19],
          [381, 56, 0.95],
          [398, 55, 1.55],
        ].map(([x, y, s]) => (
          <Path
            key={x}
            transform={`translate(${x} ${y}) scale(${s})`}
            fill={colors.bg}
            d="M0 -32L-6 -17H-3L-9 -9H-6L-12 0H12L6 -9H9L3 -17H6Z"
          />
        ))}
      </G>
    </Svg>
  );
}

export function MountainHorizon({ height = 84, reverse = false }: { height?: number; reverse?: boolean }) {
  const snow = '#FFFFFF';
  const light = '#96CFE9';
  const shade = '#62A9D0';
  const pine = '#397E9E';
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height }}
    >
      {themeName === 'dark' ? (
        <NightRange reverse={reverse} />
      ) : (
        <Svg viewBox="0 0 400 84" width="100%" height="100%" preserveAspectRatio="none">
          <Circle cx="286" cy="31" r="24" fill="#FFF0BE" opacity=".19" />
          <Circle cx="286" cy="31" r="15" fill="#FFE4A0" />
          <Path
            fill="#B0DCF1"
            d="M0 49L53 21 94 43 151 29 175 40 211 16 231 32 245 25 285 45 342 27 400 48V84H0Z"
          />
          <Path fill={light} d="M-12 68L35 32 52 41 102 7Q106 4 110 8L153 45 169 34 221 68Z" />
          <Path fill={shade} d="M105 6L153 45 169 34 221 68H67L111 40 98 33 115 27Z" />
          <Path fill={snow} d="M67 31L102 7Q106 4 110 8L137 31 118 25 116 35 102 22 90 33 91 24Z" />
          <Path fill={light} d="M180 76L246 32 261 42 311 13Q314 11 318 14L365 51 380 37 410 65V84H180Z" />
          <Path fill={shade} d="M314 12L365 51 380 37 410 65V84H272L326 47 310 37 324 32Z" />
          <Path fill={snow} d="M279 32L311 13Q314 11 318 14L347 37 328 29 325 36 310 25 303 33 299 27Z" />
          <Path fill="#BEDFEF" d="M0 37Q101 36 185 65Q284 71 400 41V84H0Z" />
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
      )}
    </View>
  );
}
