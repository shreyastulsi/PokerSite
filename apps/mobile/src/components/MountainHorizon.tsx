import { memo, useId } from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors, themeName } from '@/theme';

const dark = themeName === 'dark';
const snow = dark ? '#9EC3DF' : '#FFFFFF';
const shadow = dark ? '#17284D' : '#6DAFD0';
const near = dark ? '#0D1F39' : '#397B9B';
const gold = dark ? '#FFDA88' : '#FFCA6D';

function Pine({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <G transform={`translate(${x} ${y}) scale(${size})`}>
      <Path fill={near} d="M0 -34L-8 -18H-5L-11 -10H-7L-14 0H14L7 -10H11L5 -18H8Z" />
      <Path fill={snow} d="M0 -34L-6 -22L0 -25 6 -22Z" />
    </G>
  );
}
function Cabin({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <G transform={`translate(${x} ${y}) scale(${scale})`}>
      <Path fill={near} d="M1 0V-12L11-21H28V-24H31V-18L38-12V0Z" />
      <Path fill={dark ? '#244069' : '#5096B0'} d="M19 -12H38V0H19Z" />
      <Path fill={snow} d="M-3 -11L10 -23H29L41 -11H19L10 -19L1 -11Z" />
      <Path fill={gold} d="M7 -8h6v8H7z M22 -8h5v5h-5z M31 -8h4v5h-4z M9 -14h3v3H9z" />
    </G>
  );
}

// The same landmarks occupy the same positions under both skies.
export const MountainHorizon = memo(function MountainHorizon({
  blind,
  foreground,
}: {
  blind: number;
  foreground: boolean;
}) {
  const id = 'ridge' + useId().replace(/[^a-z0-9]/gi, '');
  const level = [10, 20, 50, 100, 200, 500, 1000].findIndex((b) => b >= blind);
  const high = level < 0 || level >= 5;
  const summit = level < 0 || level === 6;
  const trees =
    level === 1
      ? [14, 49, 69, 96, 116, 133, 175, 259, 292, 321, 354, 371, 399, 427]
      : level === 4
        ? [14, 57, 93, 317, 353, 408]
        : [7, 32, 58, 82, 106, 125, 151, 240, 268, 303, 330, 356, 379, 415];
  const shift = [0, 21, -13, 9, -24, 16, 0][level] ?? 0;
  const sunX = [276, 185, 303, 159, 225, 272, 200][level] ?? 200;
  return (
    <Svg viewBox="0 0 400 100" width="100%" height="100%" preserveAspectRatio="none">
      {!foreground ? (
        <>
          <Defs>
            <LinearGradient id={id} x1="0%" x2="0%" y1="0%" y2="100%">
              <Stop offset="0%" stopColor="#41E8CD" stopOpacity={high ? 0.68 : 0.31} />
              <Stop offset="100%" stopColor="#7882FF" stopOpacity="0" />
            </LinearGradient>
          </Defs>
          {dark && (
            <>
              <Path
                fill={'url(#' + id + ')'}
                d={high ? 'M0 16Q75 39 172 14T410 8V60H0Z' : 'M15 32Q145 6 211 23T410 14V54H0Z'}
              />
              <Path
                fill="#96FDE7"
                opacity={high ? 0.36 : 0.16}
                d="M0 19 Q115 40 187 13 T410 12 Q276 -6 187 16 T0 19"
              />
              <Path
                fill={gold}
                d="M134 9l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z M337 15l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z M69 25h2v2h-2Z M225 7h2v2h-2Z"
              />
            </>
          )}
          <Circle cx={sunX} cy={summit ? 24 : 32} r={high ? 27 : 24} fill={gold} opacity={0.18} />
          <Circle cx={sunX} cy={summit ? 24 : 32} r={high ? 16 : 14} fill={dark ? '#FFE3A2' : '#FFE4A0'} />
          <Path
            fill={dark ? '#30486E' : '#B0DCF1'}
            d="M0 50L47 29 83 57 127 26 170 51 204 36 237 47 280 23 324 46 368 30 400 43V100H0Z"
          />
          <G transform={`translate(${shift} ${summit ? 16 : 0})`}>
            <Path
              fill={dark ? '#49668C' : '#96CFE9'}
              d="M-36 80L37 37 52 44 104 7 154 48 168 39 228 82 274 49 289 55 328 17 397 65 436 49V100H-36Z"
            />
            <Path
              fill={shadow}
              d="M104 7L154 48 168 39 228 82H59L109 45 95 35 111 27Z M328 17L397 65 436 49V98H251L331 58 310 48 337 35Z"
            />
            <Path
              fill={dark ? '#FFE1A2' : snow}
              d="M65 35L104 7 143 39 118 29 116 40 102 25 92 36 93 27Z M303 41L328 17 362 41 342 34 338 41 327 31 320 40 317 34Z"
            />
          </G>
          {summit && (
            <Path
              fill={snow}
              opacity={0.88}
              d="M0 63Q17 51 41 60Q72 45 92 63Q110 54 136 63Q158 50 178 61Q211 48 242 61Q280 46 300 63Q321 57 336 60Q376 46 400 65V100H0Z"
            />
          )}
        </>
      ) : (
        <>
          <Path fill={dark ? '#203956' : '#C3E5F4'} d="M0 55Q114 81 220 70T400 54V100H0Z" />
          {level === 4 && (
            <Path fill={dark ? '#287B94' : '#6DC4DE'} d="M95 69L306 65 209 72 274 74 119 80 176 74Z" />
          )}
          {high ? (
            <>
              <Path fill={near} d="M0 22L61 52 76 47 122 80H0Z M400 17L340 58 323 53 266 83H400Z" />
              <Path
                fill={snow}
                d="M0 22L61 52 76 47 117 77 76 57 68 67 54 55 39 64Z M400 17L340 58 323 53 272 80 323 62 329 70 353 57 368 60Z"
              />
              <Path fill={shadow} d="M0 58L68 78 104 69 148 90H0Z M400 47L365 75 338 69 289 91H400Z" />
            </>
          ) : (
            <>
              {trees.map((x, i) => (
                <Pine
                  key={x}
                  x={x}
                  y={81 + Math.sin(x) * 4}
                  size={(level === 1 ? 1.35 : level === 4 ? 0.62 : 1) * (0.62 + ((i * 13) % 7) * 0.13)}
                />
              ))}
              {level === 0 && <Cabin x={254} y={78} scale={0.98} />}
              {level === 1 && <Cabin x={203} y={76} scale={0.67} />}
              {level === 2 && (
                <>
                  <Cabin x={129} y={79} scale={1} />
                  <Cabin x={175} y={78} scale={0.78} />
                  <Cabin x={213} y={80} scale={1.3} />
                  <Cabin x={268} y={78} scale={0.83} />
                </>
              )}
              {level === 3 && (
                <>
                  <Cabin x={202} y={81} scale={1.84} />
                  <Cabin x={166} y={81} scale={1.23} />
                  <Cabin x={258} y={81} scale={1.22} />
                </>
              )}
            </>
          )}
          <Path fill={colors.bg} d="M0 66Q91 86 196 78T400 65V100H0Z" />
          {level === 0 && (
            <Path
              fill={dark ? '#327995' : '#96D7EF'}
              d="M170 79L213 78Q203 81 224 84T198 91L252 98H154Q165 92 198 89T181 84Q174 82 196 80Z"
            />
          )}
          {dark && !high && (
            <Path fill={gold} opacity={0.6} d="M161 83L267 80 235 83Z M220 87L265 85 255 87Z" />
          )}
          <Rect y={98} width={400} height={2} fill={colors.bg} />
        </>
      )}
    </Svg>
  );
});
