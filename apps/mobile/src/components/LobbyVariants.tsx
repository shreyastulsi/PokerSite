import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { BearPeek } from '@/components/Bear';
import { Txt } from '@/components/ui';
import { Lights } from '@/components/Weather';
import { DIPPER, crystalPath } from '@/lib/tableShape';
import { scatter } from '@/lib/weather';
import { colors, space, themeName } from '@/theme';

/**
 * MOCKS ONLY. Other ways the lobby could look, switched by `look` so they can be put side by side.
 * Nothing here is drawn unless a look other than the default is chosen (web: localStorage `look` = d, e, f or g).
 */
export type LobbyLook = 'c' | 'd' | 'e' | 'f' | 'g';

export function lobbyLook(): LobbyLook {
  try {
    const saved = (globalThis as { localStorage?: { getItem(key: string): string | null } }).localStorage?.getItem('look');
    if (saved === 'd' || saved === 'e' || saved === 'f' || saved === 'g') return saved;
  } catch { /* no storage: the default look */ }
  return 'c';
}

const clean = (id: string) => id.replace(/[^a-zA-Z0-9]/g, '');

// ---------------------------------------------------------------------------------------------
// D. Postcard: the scene is a picture in its own frame, with the bear large in it. The page under it is calm.

const FAR = 'M0 66 L8 54 L14 61 L24 44 L33 58 L40 50 L50 63 L58 56 L66 65 L100 68 L100 100 L0 100 Z';
const NEAR = 'M0 78 L10 66 L18 73 L28 59 L38 74 L46 68 L56 79 L100 82 L100 100 L0 100 Z';
const NEAR_SHADE = ['M28 59 L38 74 L33 80 L29.4 68 Z', 'M10 66 L18 73 L14.5 79 L11 71 Z', 'M46 68 L56 79 L51 83 L47.4 74 Z'];
const CAPS = ['M28 59 L31.6 64.4 L29.6 63.4 L28 65.6 L26.3 63.3 L24.6 64.2 Z', 'M10 66 L12.8 69.8 L11 69.2 L10 70.8 L8.8 69 L7.4 69.6 Z',
  'M46 68 L49.2 72.4 L47.4 71.7 L46 73.4 L44.6 71.6 L43 72.2 Z', 'M24 44 L27.8 50 L25.6 49 L24 51.4 L22.2 48.9 L20.2 50.2 Z', 'M40 50 L43.4 55 L41.5 54.2 L40 56.2 L38.5 54.1 L36.8 54.9 Z'];
const FIELD = 'M0 86 Q30 76 60 82 T100 76 L100 100 L0 100 Z';
const CARD_STARS: readonly (readonly [number, number, number])[] = [[6, 9, 0.5], [16, 22, 0.35], [33, 12, 0.3], [47, 6, 0.4], [58, 20, 0.3], [66, 8, 0.45], [78, 15, 0.35], [90, 7, 0.45], [95, 26, 0.3], [84, 34, 0.3]];

export function PostcardHero(props: { greeting: string; name: string }) {
  const id = clean(useId());
  const dark = themeName === 'dark';
  const height = 178;
  const { top, mid, ribbonA, ribbonB, ribbonC, star, ridge, ridgeEdge } = colors.sky;
  return (
    <View testID="lobby-postcard" style={{ marginTop: space.md, height, borderRadius: 26, overflow: 'hidden', borderWidth: 1, borderColor: dark ? colors.border : ribbonA }}>
      <Svg width="100%" height={height} viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`pcSky${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} stopOpacity={1} />
            <Stop offset="0.7" stopColor={dark ? mid : ribbonB} stopOpacity={1} />
            <Stop offset="1" stopColor={dark ? mid : mid} stopOpacity={1} />
          </LinearGradient>
          <RadialGradient id={`pcSun${id}`} cx="0.5" cy="0.5" r="0.5">
            <Stop offset="0" stopColor={star} stopOpacity={0.95} />
            <Stop offset="1" stopColor={star} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100" height="100" fill={`url(#pcSky${id})`} />
        {dark
          ? CARD_STARS.map(([x, y, r]) => <Circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={star} opacity={0.8} />)
          : <><Ellipse cx="56" cy="34" rx="30" ry="46" fill={`url(#pcSun${id})`} /><Ellipse cx="56" cy="34" rx="3.6" ry="7.4" fill={star} /></>}
      </Svg>
      {dark ? <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: height * 0.9 }}><Lights moving /></View> : null}
      <Svg width="100%" height={height} viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`pcFar${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={dark ? ribbonB : ribbonA} stopOpacity={dark ? 0.55 : 0.85} />
            <Stop offset="1" stopColor={dark ? top : ribbonB} stopOpacity={dark ? 0.9 : 0.6} />
          </LinearGradient>
          <LinearGradient id={`pcNear${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={dark ? top : ribbonA} stopOpacity={1} />
            <Stop offset="1" stopColor={dark ? ridge : mid} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Path d={FAR} fill={`url(#pcFar${id})`} />
        <Path d={NEAR} fill={`url(#pcNear${id})`} />
        {NEAR_SHADE.map((d) => <Path key={d} d={d} fill={dark ? ridge : ribbonC} opacity={dark ? 0.6 : 0.2} />)}
        {CAPS.map((d) => <Path key={d} d={d} fill={dark ? ridgeEdge : ribbonA} opacity={dark ? 0.85 : 1} />)}
        <Path d={FIELD} fill={ridge} />
        <Path d="M0 86 Q30 76 60 82 T100 76" fill="none" stroke={ridgeEdge} strokeWidth={0.5} opacity={dark ? 0.5 : 0.9} />
      </Svg>
      <View style={{ position: 'absolute', right: 4, bottom: -6 }}><BearPeek width={176} /></View>
      <View style={{ padding: space.lg, maxWidth: '64%' }}>
        <Txt style={{ color: colors.text, opacity: 0.8 }}>{props.greeting},</Txt>
        <Txt variant="h1" numberOfLines={1}>{props.name}</Txt>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// E. Deep block: one block of the theme's strongest colour holds the top bar, the greeting and the bear, with a rail
// along its lower edge like the table's. Travels with the page.

/** The colour for words written on the block. */
export const onBlock = () => (themeName === 'dark' ? colors.text : colors.table.onFelt);

export function DeepBlock(props: { height?: number }) {
  const id = clean(useId());
  const dark = themeName === 'dark';
  const height = props.height ?? 186;
  const { top, mid, ribbonA, ribbonB, star } = colors.sky;
  const rail = dark ? ribbonA : colors.sky.ribbonA;
  return (
    <View pointerEvents="none" testID="lobby-block" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left: 0, right: 0, top: -400, height: height + 400, borderBottomLeftRadius: 44, borderBottomRightRadius: 44, backgroundColor: rail, opacity: 1,
        boxShadow: dark ? `0 6px 26px ${ribbonA}55` : `0 10px 24px ${colors.table.feltEdge}44` }}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: dark ? 2 : 5, borderBottomLeftRadius: 42, borderBottomRightRadius: 42, overflow: 'hidden', backgroundColor: dark ? mid : colors.table.felt }}>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }}>
          <Svg width="100%" height={height} viewBox={`0 0 390 ${height}`} preserveAspectRatio="xMidYMid slice">
            <Defs>
              <LinearGradient id={`blk${id}`} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={dark ? top : colors.table.feltCore} stopOpacity={1} />
                <Stop offset="1" stopColor={dark ? mid : colors.table.felt} stopOpacity={1} />
              </LinearGradient>
              <RadialGradient id={`blkGlow${id}`} cx="0.78" cy="0.62" rx="0.42" ry="0.6">
                <Stop offset="0" stopColor={dark ? ribbonB : star} stopOpacity={dark ? 0.5 : 0.42} />
                <Stop offset="1" stopColor={dark ? ribbonB : star} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width="390" height={height} fill={`url(#blk${id})`} />
            <Rect width="390" height={height} fill={`url(#blkGlow${id})`} />
            {dark ? null : (
              <>
                <Path d={crystalPath(306, 112, 104, Math.PI / 6)} stroke={star} strokeWidth={2.2} strokeLinecap="round" fill="none" opacity={0.2} />
                <Path d={crystalPath(54, 168, 44, 0.2)} stroke={star} strokeWidth={1.6} strokeLinecap="round" fill="none" opacity={0.16} />
                <Path d={crystalPath(196, 20, 30, 0.5)} stroke={star} strokeWidth={1.4} strokeLinecap="round" fill="none" opacity={0.14} />
              </>
            )}
            {dark ? CARD_STARS.map(([x, y, r]) => <Circle key={`${x}-${y}`} cx={x * 3.9} cy={y * 1.6} r={r * 2.4} fill={star} opacity={0.75} />) : null}
          </Svg>
          {dark ? <View style={StyleSheet.absoluteFill}><Lights moving /></View> : null}
        </View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// F. Engraved: line work like the table's own, running down the page behind everything. By day, snow crystals cut into
// the ice; at night, a star chart whose constellations are the Great Bear and the suits. Stays put.

const SPADE: readonly (readonly [number, number])[] = [[0, -1], [0.55, -0.25], [0.8, 0.25], [0.45, 0.6], [0.12, 0.42], [0.25, 0.95], [-0.25, 0.95], [-0.12, 0.42], [-0.45, 0.6], [-0.8, 0.25], [-0.55, -0.25]];
const HEART: readonly (readonly [number, number])[] = [[0, 0.9], [-0.8, 0.05], [-0.75, -0.5], [-0.4, -0.8], [0, -0.45], [0.4, -0.8], [0.75, -0.5], [0.8, 0.05]];
const DIAMOND: readonly (readonly [number, number])[] = [[0, -1], [0.65, 0], [0, 1], [-0.65, 0]];
const place = (shape: readonly (readonly [number, number])[], cx: number, cy: number, size: number) => shape.map(([x, y]) => [cx + x * size, cy + y * size] as const);
const SKY_FIGURES = [
  { points: place(SPADE, 326, 628, 50), closed: true },
  { points: place(HEART, 58, 508, 40), closed: true },
  { points: place(DIAMOND, 46, 742, 34), closed: true },
];
const DUST = Array.from({ length: 46 }, (_, i) => [scatter(i, 31) * 390, scatter(i, 32) * 844, 0.5 + scatter(i, 33) * 0.9] as const);

export function EngravedBackdrop() {
  const id = clean(useId());
  const dark = themeName === 'dark';
  const { top, ribbonA, ribbonB, ribbonC, star } = colors.sky;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="lobby-engraved"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="xMidYMin slice">
        <Defs>
          <LinearGradient id={`eng${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} stopOpacity={dark ? 0.95 : 0.85} />
            <Stop offset="0.45" stopColor={top} stopOpacity={dark ? 0.3 : 0.25} />
            <Stop offset="1" stopColor={dark ? ribbonB : ribbonB} stopOpacity={dark ? 0.2 : 0.45} />
          </LinearGradient>
          <RadialGradient id={`engGlow${id}`} cx="0.25" cy="0.1" rx="0.9" ry="0.3">
            <Stop offset="0" stopColor={dark ? ribbonA : star} stopOpacity={dark ? 0.3 : 0.8} />
            <Stop offset="1" stopColor={dark ? ribbonA : star} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="390" height="844" fill={`url(#eng${id})`} />
        <Rect width="390" height="844" fill={`url(#engGlow${id})`} />
        {dark ? (
          <>
            {DUST.map(([x, y, r]) => <Circle key={`${x}`} cx={x} cy={y} r={r} fill={star} opacity={0.45} />)}
            {SKY_FIGURES.map((figure, n) => (
              <G key={n}>
                <Path d={`M${figure.points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')}${figure.closed ? ' Z' : ''}`}
                  fill="none" stroke={ribbonB} strokeWidth={1.2} opacity={0.6} />
                {figure.points.map(([x, y], i) => (
                  <G key={i}><Circle cx={x} cy={y} r={6} fill={ribbonB} opacity={0.22} /><Circle cx={x} cy={y} r={2.3} fill={star} /></G>
                ))}
              </G>
            ))}
          </>
        ) : (
          <>
            {[[408, 486, 150, Math.PI / 6], [-22, 706, 132, 0.2]].map(([cx, cy, r, turn]) => (
              <G key={`${cx}`}>
                <Path d={crystalPath(cx, cy + 2.5, r, turn)} stroke={ribbonC} strokeWidth={r > 100 ? 5 : 3.4} strokeLinecap="round" fill="none" opacity={0.13} />
                <Path d={crystalPath(cx, cy, r, turn)} stroke={ribbonA} strokeWidth={r > 100 ? 3.2 : 2.2} strokeLinecap="round" fill="none" opacity={0.95} />
              </G>
            ))}
          </>
        )}
      </Svg>
    </View>
  );
}

const RING_STARS = Array.from({ length: 9 }, (_, i) => {
  const angle = scatter(i, 41) * Math.PI * 2; const r = i % 2 === 0 ? 100 : 66;
  return [309 + Math.cos(angle) * r, 118 + Math.sin(angle) * r, 1.6 + scatter(i, 42) * 1.6] as const;
});
const TICKS = Array.from({ length: 24 }, (_, i) => {
  const angle = (i * Math.PI) / 12; const inner = i % 6 === 0 ? 90 : 95;
  return `M${(309 + Math.cos(angle) * inner).toFixed(1)} ${(118 + Math.sin(angle) * inner).toFixed(1)} L${(309 + Math.cos(angle) * 100).toFixed(1)} ${(118 + Math.sin(angle) * 100).toFixed(1)}`;
}).join(' ');
const HALO_DIPPER = DIPPER.map(([x, y]) => [196 + x * 104, 18 + y * 104] as const);

/** F's emblem: the bear at the heart of a snow crystal by day and of a star chart at night, as it is at the middle of the table. Travels with the page. */
export function EmblemHalo() {
  const dark = themeName === 'dark';
  const { ribbonA, ribbonB, ribbonC, star, ridgeEdge } = colors.sky;
  return (
    <View pointerEvents="none" testID="lobby-emblem" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 250 }}>
      <Svg width="100%" height={250} viewBox="0 0 390 250" preserveAspectRatio="xMaxYMin meet">
        {dark ? (
          <>
            <Circle cx={309} cy={118} r={100} fill="none" stroke={ridgeEdge} strokeWidth={1} opacity={0.4} />
            <Circle cx={309} cy={118} r={66} fill="none" stroke={ribbonB} strokeWidth={1} strokeDasharray="2 6" opacity={0.7} />
            <Path d={TICKS} stroke={ridgeEdge} strokeWidth={1} opacity={0.5} fill="none" />
            <Path d={`M${HALO_DIPPER.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')}`} fill="none" stroke={ribbonA} strokeWidth={1.2} opacity={0.7} />
            {HALO_DIPPER.map(([x, y], i) => <G key={i}><Circle cx={x} cy={y} r={5.5} fill={ribbonA} opacity={0.25} /><Circle cx={x} cy={y} r={2.2} fill={star} /></G>)}
            {RING_STARS.map(([x, y, r], i) => <G key={i}><Circle cx={x} cy={y} r={r * 2.6} fill={ribbonB} opacity={0.25} /><Circle cx={x} cy={y} r={r} fill={star} /></G>)}
          </>
        ) : (
          <>
            <Path d={crystalPath(309, 120.5, 104, Math.PI / 6)} stroke={ribbonC} strokeWidth={4.4} strokeLinecap="round" fill="none" opacity={0.16} />
            <Path d={crystalPath(309, 118, 104, Math.PI / 6)} stroke={ribbonA} strokeWidth={2.8} strokeLinecap="round" fill="none" />
            <Circle cx={309} cy={118} r={104} fill="none" stroke={ribbonA} strokeWidth={1.4} strokeDasharray="1 7" strokeLinecap="round" opacity={0.9} />
          </>
        )}
      </Svg>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// G. Quiet: one soft wash of sky colour at the top and nothing drawn behind the words. Stays put.

export function QuietBackdrop() {
  const id = clean(useId());
  const dark = themeName === 'dark';
  const { top, ribbonA, ribbonB } = colors.sky;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="lobby-quiet"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`quiet${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} stopOpacity={dark ? 0.9 : 0.75} />
            <Stop offset="0.4" stopColor={top} stopOpacity={dark ? 0.25 : 0.2} />
            <Stop offset="1" stopColor={top} stopOpacity={dark ? 0.12 : 0.3} />
          </LinearGradient>
          <RadialGradient id={`quietGlow${id}`} cx="0.8" cy="0.06" rx="0.7" ry="0.24">
            <Stop offset="0" stopColor={ribbonA} stopOpacity={dark ? 0.26 : 0.85} />
            <Stop offset="1" stopColor={dark ? ribbonB : ribbonA} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100" height="100" fill={`url(#quiet${id})`} />
        <Rect width="100" height="100" fill={`url(#quietGlow${id})`} />
      </Svg>
    </View>
  );
}
