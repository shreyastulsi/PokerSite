import { useEffect, useId, useMemo, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet } from 'react-native';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Line, LinearGradient, Path, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';
import { darken, lighten, mix } from '@/lib/colorMix';
import { DIPPER, around, crystalPath, openRim, outline, type RimPoint } from '@/lib/tableShape';
import { scatter } from '@/lib/weather';
import { colors, themeName } from '@/theme';

/** Where the table sits inside the space it is given, as fractions of that space. Seats and bets are placed around it. */
export const TABLE_INSET = { x: 0.11, y: 0.09 } as const;
const RAIL = 16;
const NATIVE = Platform.OS !== 'web';

interface Shape { w: number; h: number; x: number; y: number; tw: number; th: number; r: number; ids: Record<'glow' | 'rail' | 'felt' | 'edge' | 'wash' | 'wash2' | 'clip' | 'frost', string> }

/**
 * The table. Two designs, one per theme, both our own:
 *
 * Light, a table cut from ice: a rail of frosted ice blocks, a frozen surface engraved with snow
 * crystals and hairline cracks, and shards of ice growing from behind the rail.
 *
 * Dark, a star chart: midnight felt engraved like a sky map (a ring of tick marks, scattered stars,
 * the Big Dipper of the Great Bear and the North Star) under a wash of aurora, in a rail of dark
 * stone with a band of aurora light running round its edge.
 *
 * With `moving`, the light round the dark rail breathes and the glints on the ice twinkle. `seats`
 * is where the players sit, in pixels, so the ice shards can grow in the gaps between them.
 */
export function TableArt(props: { width: number; height: number; moving?: boolean; seats?: readonly { x: number; y: number }[] }) {
  const { width: w, height: h } = props;
  const prefix = `ta${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const shape = useMemo<Shape>(() => {
    const x = w * TABLE_INSET.x;
    const y = h * TABLE_INSET.y;
    const tw = w - 2 * x;
    const th = h - 2 * y;
    const id = (name: string) => `${prefix}${name}`;
    return {
      w, h, x, y, tw, th, r: Math.min(tw, th) / 2,
      ids: { glow: id('glow'), rail: id('rail'), felt: id('felt'), edge: id('edge'), wash: id('wash'), wash2: id('wash2'), clip: id('clip'), frost: id('frost') },
    };
  }, [w, h, prefix]);
  if (w === 0 || h === 0) return null;
  return themeName === 'dark' ? <StarChartTable shape={shape} moving={!!props.moving} /> : <IceTable shape={shape} moving={!!props.moving} seats={props.seats ?? []} />;
}

const layer = { position: 'absolute' as const, left: 0, top: 0 };
const url = (id: string) => `url(#${id})`;

/** A value that swings slowly between 1 and `low` and back while `moving`, and rests at 1 otherwise. */
function useBreath(moving: boolean, low: number, half: number): Animated.Value {
  const breath = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!moving) { breath.setValue(1); return; }
    const running = Animated.loop(Animated.sequence([
      Animated.timing(breath, { toValue: low, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE }),
      Animated.timing(breath, { toValue: 1, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE }),
    ]));
    running.start();
    return () => running.stop();
  }, [breath, moving, low, half]);
  return breath;
}

// ------------------------------------------------------------------ light: the ice table

/** A shard of ice standing out from the rail: two faces, one catching the light. */
function Shard(props: { base: RimPoint; lean: number; length: number; width: number; shift: number }) {
  const { base } = props;
  // Along the rail, and outward turned by `lean`.
  const tx = -base.ny;
  const ty = base.nx;
  const cos = Math.cos(props.lean);
  const sin = Math.sin(props.lean);
  const dx = base.nx * cos - base.ny * sin;
  const dy = base.nx * sin + base.ny * cos;
  const px = -dy;
  const py = dx;
  const bx = base.x - base.nx * 4 + tx * props.shift;
  const by = base.y - base.ny * 4 + ty * props.shift;
  const half = props.width / 2;
  const at = (along: number, across: number) => `${(bx + dx * along + px * across).toFixed(1)},${(by + dy * along + py * across).toFixed(1)}`;
  const tip = at(props.length, 0);
  return (
    <>
      <Polygon points={`${at(0, -half * 0.7)} ${at(props.length * 0.58, -half)} ${tip} ${at(0, 0)}`} fill="#FFFFFF" opacity={0.95} />
      <Polygon points={`${at(0, half * 0.7)} ${at(props.length * 0.58, half)} ${tip} ${at(0, 0)}`} fill={lighten(colors.table.felt, 0.15)} />
      <Polygon points={`${at(0, -half * 0.7)} ${at(props.length * 0.58, -half)} ${tip} ${at(props.length * 0.58, half)} ${at(0, half * 0.7)}`} fill="none" stroke={colors.table.rail} strokeWidth={1} strokeLinejoin="round" opacity={0.55} />
    </>
  );
}

const SHARDS = [
  { lean: -0.5, length: 19, width: 9, shift: -12 },
  { lean: -0.2, length: 27, width: 11, shift: -5 },
  { lean: 0.08, length: 36, width: 13, shift: 3 },
  { lean: 0.5, length: 21, width: 10, shift: 12 },
] as const;

/** Where the small crystals lie on the ice: [across, down, size, turn], as shares of the surface. */
const SMALL_CRYSTALS: readonly (readonly [number, number, number, number])[] = [
  [0.27, 0.16, 15, 0.3], [0.76, 0.2, 11, 0.1], [0.2, 0.36, 9, 0.5], [0.83, 0.4, 13, 0.25],
  [0.18, 0.66, 12, 0.15], [0.8, 0.68, 16, 0.4], [0.33, 0.86, 10, 0.2], [0.66, 0.88, 13, 0.05],
];

function IceTable(props: { shape: Shape; moving: boolean; seats: readonly { x: number; y: number }[] }) {
  const { w, h, x, y, tw, th, r, ids } = props.shape;
  const box = { x, y, w: tw, h: th };
  const felt = { x: x + RAIL, y: y + RAIL, w: tw - 2 * RAIL, h: th - 2 * RAIL };
  const cx = w / 2;
  const cy = h / 2;
  const rim = useMemo(() => outline(box), [x, y, tw, th]); // eslint-disable-line react-hooks/exhaustive-deps
  const cuts = useMemo(() => around(rim, 34), [rim]);
  // Clusters of shards grow from behind the rail in the widest gaps between the seats.
  const seatKey = props.seats.map((s) => `${Math.round(s.x)},${Math.round(s.y)}`).join(' ');
  const clusters = useMemo(() => openRim(rim, props.seats, 4), [rim, seatKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const twinkle = useBreath(props.moving, 0.25, 1700);
  const glints = [[0.3, 0.27], [0.72, 0.33], [0.24, 0.78], [0.7, 0.8], [0.52, 0.12]] as const;
  const big = Math.min(felt.w, felt.h) * 0.4;
  return (
    <>
    <Svg width={w} height={h} style={layer} pointerEvents="none">
      <Defs>
        <RadialGradient id={ids.glow} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={colors.accent} stopOpacity={0.26} />
          <Stop offset="0.7" stopColor={colors.accent} stopOpacity={0.07} />
          <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
        </RadialGradient>
        {/* Frosted ice: white where the light lands, deepening to glacier blue underneath. */}
        <LinearGradient id={ids.rail} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="0.5" stopColor={lighten(colors.table.felt, 0.5)} />
          <Stop offset="1" stopColor={mix(colors.table.feltEdge, colors.table.rail, 0.35)} />
        </LinearGradient>
        <RadialGradient id={ids.felt} cx="50%" cy="40%" r="66%">
          <Stop offset="0" stopColor={lighten(colors.table.felt, 0.55)} />
          <Stop offset="0.55" stopColor={lighten(colors.table.felt, 0.12)} />
          <Stop offset="1" stopColor={colors.table.feltEdge} />
        </RadialGradient>
        <ClipPath id={ids.clip}><Rect x={felt.x} y={felt.y} width={felt.w} height={felt.h} rx={r - RAIL} /></ClipPath>
      </Defs>
      <Ellipse cx={cx} cy={cy} rx={w * 0.62} ry={h * 0.56} fill={url(ids.glow)} />
      {/* Two soft layers stand in for a shadow under the table. */}
      <Rect x={x - 3} y={y + 5} width={tw + 6} height={th + 6} rx={r + 3} fill={colors.table.rail} opacity={0.12} />
      <Rect x={x} y={y + 6} width={tw} height={th} rx={r} fill={colors.table.rail} opacity={0.2} />
      {clusters.map((base, c) => SHARDS.map((shard, i) => <Shard key={`${c}-${i}`} base={base} {...shard} />))}

      {/* The rail: blocks of ice, with a cut between each and a deep blue edge so it stands off the page. */}
      <Rect x={x} y={y} width={tw} height={th} rx={r} fill={url(ids.rail)} stroke={colors.table.rail} strokeWidth={2.5} />
      {cuts.map((p, i) => (
        <G key={i}>
          <Line x1={p.x - p.nx * 1.5} y1={p.y - p.ny * 1.5} x2={p.x - p.nx * (RAIL - 1)} y2={p.y - p.ny * (RAIL - 1)} stroke={colors.table.rail} strokeWidth={1.1} opacity={0.4} />
          <Line x1={p.x - p.nx * 2 + p.ny * 1.4} y1={p.y - p.ny * 2 - p.nx * 1.4} x2={p.x - p.nx * (RAIL - 2) + p.ny * 1.4} y2={p.y - p.ny * (RAIL - 2) - p.nx * 1.4} stroke="#FFFFFF" strokeWidth={1.1} opacity={0.9} />
        </G>
      ))}
      <Rect x={x + 3} y={y + 3} width={tw - 6} height={th - 6} rx={r - 3} fill="none" stroke="#FFFFFF" strokeWidth={1.6} opacity={0.85} />

      {/* The frozen surface. */}
      <Rect x={felt.x} y={felt.y} width={felt.w} height={felt.h} rx={r - RAIL} fill={url(ids.felt)} stroke={colors.table.rail} strokeWidth={1.5} />
      <G clipPath={url(ids.clip)}>
        {/* Frost creeping in from the edge. */}
        <Rect x={felt.x + 5} y={felt.y + 5} width={felt.w - 10} height={felt.h - 10} rx={r - RAIL - 5} fill="none" stroke="#FFFFFF" strokeWidth={12} opacity={0.28} />
        <Rect x={felt.x + 2} y={felt.y + 2} width={felt.w - 4} height={felt.h - 4} rx={r - RAIL - 2} fill="none" stroke="#FFFFFF" strokeWidth={4} opacity={0.5} />
        {/* The great crystal cut into the middle of the ice, and smaller ones round it. */}
        <Path d={crystalPath(cx, cy, big, Math.PI / 6)} stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round" fill="none" opacity={0.22} />
        <Path d={crystalPath(cx, cy, big, Math.PI / 6)} stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" fill="none" opacity={0.75} />
        {SMALL_CRYSTALS.map(([ax, ay, size, turn], i) => (
          <Path key={i} d={crystalPath(felt.x + ax * felt.w, felt.y + ay * felt.h, size, turn)} stroke="#FFFFFF" strokeWidth={1.3} strokeLinecap="round" fill="none" opacity={0.62} />
        ))}
        {/* Hairline cracks running in from the rim. */}
        <Path
          d={`M${felt.x + felt.w * 0.06} ${felt.y + felt.h * 0.3} l${felt.w * 0.1} ${felt.h * 0.03} l${felt.w * 0.05} ${-felt.h * 0.025} l${felt.w * 0.07} ${felt.h * 0.04}`
            + ` M${felt.x + felt.w * 0.21} ${felt.y + felt.h * 0.305} l${felt.w * 0.03} ${felt.h * 0.05}`
            + ` M${felt.x + felt.w * 0.95} ${felt.y + felt.h * 0.56} l${-felt.w * 0.09} ${felt.h * 0.02} l${-felt.w * 0.06} ${felt.h * 0.045} l${-felt.w * 0.08} ${-felt.h * 0.01}`
            + ` M${felt.x + felt.w * 0.8} ${felt.y + felt.h * 0.625} l${-felt.w * 0.02} ${felt.h * 0.05}`
            + ` M${felt.x + felt.w * 0.42} ${felt.y + felt.h * 0.985} l${felt.w * 0.03} ${-felt.h * 0.05} l${felt.w * 0.06} ${-felt.h * 0.015}`}
          stroke="#FFFFFF" strokeWidth={1} strokeLinejoin="round" fill="none" opacity={0.6} />
      </G>
      {/* The betting line. */}
      <Rect x={felt.x + 20} y={felt.y + 20} width={felt.w - 40} height={felt.h - 40} rx={r - RAIL - 20} fill="none" stroke={colors.table.rail} strokeWidth={1.2} strokeDasharray="2 6" strokeLinecap="round" opacity={0.4} />
    </Svg>
    {/* Glints where the ice catches the sun. On their own layer so they can twinkle. */}
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: twinkle }]}>
      <Svg width={w} height={h} style={layer}>
        {glints.map(([ax, ay], i) => {
          const gx = felt.x + ax * felt.w;
          const gy = felt.y + ay * felt.h;
          return <Path key={i} d={`M${gx} ${gy - 5} L${gx + 1.2} ${gy - 1.2} L${gx + 5} ${gy} L${gx + 1.2} ${gy + 1.2} L${gx} ${gy + 5} L${gx - 1.2} ${gy + 1.2} L${gx - 5} ${gy} L${gx - 1.2} ${gy - 1.2} Z`} fill="#FFFFFF" opacity={0.95} />;
        })}
      </Svg>
    </Animated.View>
    </>
  );
}

// ------------------------------------------------------------------ dark: the star chart table

/** The colours of the light round the rail, in order round the table. */
const AURORA = [colors.sky.ribbonA, colors.accent, colors.sky.ribbonB, colors.sky.ribbonC] as const;
const auroraAt = (share: number): string => {
  const place = (((share % 1) + 1) % 1) * AURORA.length;
  const from = Math.floor(place) % AURORA.length;
  return mix(AURORA[from]!, AURORA[(from + 1) % AURORA.length]!, place - Math.floor(place));
};

function StarChartTable(props: { shape: Shape; moving: boolean }) {
  const { w, h, x, y, tw, th, r, ids } = props.shape;
  const felt = { x: x + RAIL, y: y + RAIL, w: tw - 2 * RAIL, h: th - 2 * RAIL };
  const cx = w / 2;
  const cy = h / 2;
  const line = colors.table.plateBorder;
  const star = colors.sky.star;
  const stone = mix(colors.table.plate, colors.table.rail, 0.2);
  const lamps = useMemo(() => around(outline({ x, y, w: tw, h: th }, RAIL / 2), 30), [x, y, tw, th]);
  const ticks = useMemo(() => around(outline(felt, 20), 13), [felt.x, felt.y, felt.w, felt.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const field = useMemo(() => Array.from({ length: 46 }, (_, i) => ({
    x: felt.x + (0.08 + scatter(i, 21) * 0.84) * felt.w, y: felt.y + (0.04 + scatter(i, 22) * 0.92) * felt.h,
    size: 0.5 + scatter(i, 23) * 1, opacity: 0.25 + scatter(i, 24) * 0.55,
  })), [felt.x, felt.y, felt.w, felt.h]);
  // The Big Dipper lies across the lower part of the table, between the board and the player's own seat.
  const span = felt.w * 0.62;
  const dipper = DIPPER.map(([dx, dy]) => ({ x: felt.x + felt.w * 0.19 + dx * span, y: cy + 62 + dy * span * 0.62 }));
  // The North Star lies where the two pointer stars of the bowl lead, as it does in the sky.
  const [merak, dubhe] = [dipper[5]!, dipper[6]!];
  const north = { x: dubhe.x + (dubhe.x - merak.x) * 4.6, y: dubhe.y + (dubhe.y - merak.y) * 4.6 };

  // The light round the rail breathes when the weather is moving.
  const breath = useBreath(props.moving, 0.45, 2600);

  return (
    <>
      <Svg width={w} height={h} style={layer} pointerEvents="none">
        <Defs>
          <RadialGradient id={ids.glow} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={colors.sky.ribbonB} stopOpacity={0.3} />
            <Stop offset="0.7" stopColor={colors.accent} stopOpacity={0.08} />
            <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id={ids.rail} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={lighten(stone, 0.22)} />
            <Stop offset="0.4" stopColor={stone} />
            <Stop offset="1" stopColor={darken(stone, 0.45)} />
          </LinearGradient>
          <RadialGradient id={ids.felt} cx="50%" cy="42%" r="64%">
            <Stop offset="0" stopColor={lighten(colors.table.felt, 0.14)} />
            <Stop offset="0.55" stopColor={colors.table.felt} />
            <Stop offset="1" stopColor={darken(colors.table.feltEdge, 0.45)} />
          </RadialGradient>
          <RadialGradient id={ids.wash} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={colors.sky.ribbonA} stopOpacity={0.3} />
            <Stop offset="1" stopColor={colors.sky.ribbonA} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={ids.wash2} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={colors.sky.ribbonB} stopOpacity={0.34} />
            <Stop offset="1" stopColor={colors.sky.ribbonB} stopOpacity={0} />
          </RadialGradient>
          <ClipPath id={ids.clip}><Rect x={felt.x} y={felt.y} width={felt.w} height={felt.h} rx={r - RAIL} /></ClipPath>
        </Defs>
        <Ellipse cx={cx} cy={cy} rx={w * 0.62} ry={h * 0.56} fill={url(ids.glow)} />
        <Rect x={x - 3} y={y + 5} width={tw + 6} height={th + 6} rx={r + 3} fill="#000000" opacity={0.18} />
        <Rect x={x} y={y + 6} width={tw} height={th} rx={r} fill="#000000" opacity={0.3} />
        {/* The rail: dark polished stone. */}
        <Rect x={x} y={y} width={tw} height={th} rx={r} fill={url(ids.rail)} />
        <Rect x={x + 2.5} y={y + 2.5} width={tw - 5} height={th - 5} rx={r - 2.5} fill="none" stroke="#FFFFFF" strokeWidth={1} opacity={0.14} />

        {/* The felt: a night sky, darker towards the rail. */}
        <Rect x={felt.x} y={felt.y} width={felt.w} height={felt.h} rx={r - RAIL} fill={url(ids.felt)} />
        <G clipPath={url(ids.clip)}>
          {/* A wash of aurora across the sky. */}
          <Ellipse cx={felt.x + felt.w * 0.3} cy={felt.y + felt.h * 0.2} rx={felt.w * 0.62} ry={felt.h * 0.17} fill={url(ids.wash)} transform={`rotate(-24 ${felt.x + felt.w * 0.3} ${felt.y + felt.h * 0.2})`} />
          <Ellipse cx={felt.x + felt.w * 0.72} cy={felt.y + felt.h * 0.83} rx={felt.w * 0.66} ry={felt.h * 0.16} fill={url(ids.wash2)} transform={`rotate(-24 ${felt.x + felt.w * 0.72} ${felt.y + felt.h * 0.83})`} />
          {field.map((s, i) => <Circle key={i} cx={s.x} cy={s.y} r={s.size} fill={star} opacity={s.opacity} />)}
          {/* The chart's ring: fine tick marks all the way round, a longer one every fifth. */}
          <Rect x={felt.x + 20} y={felt.y + 20} width={felt.w - 40} height={felt.h - 40} rx={r - RAIL - 20} fill="none" stroke={line} strokeWidth={1} opacity={0.34} />
          {ticks.map((p, i) => {
            const reach = i % 5 === 0 ? 7 : 3.5;
            return <Line key={i} x1={p.x} y1={p.y} x2={p.x - p.nx * reach} y2={p.y - p.ny * reach} stroke={line} strokeWidth={1} opacity={i % 5 === 0 ? 0.5 : 0.28} />;
          })}
          <Rect x={felt.x + 31} y={felt.y + 31} width={felt.w - 62} height={felt.h - 62} rx={r - RAIL - 31} fill="none" stroke={line} strokeWidth={0.8} strokeDasharray="1 5" opacity={0.3} />
          {/* The Big Dipper, joined up as on a star chart. */}
          <Path d={`M${dipper.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L')} L${dipper[3]!.x.toFixed(1)} ${dipper[3]!.y.toFixed(1)}`} stroke={line} strokeWidth={1} strokeLinejoin="round" fill="none" opacity={0.5} />
          {dipper.map((p, i) => (
            <G key={i}>
              <Circle cx={p.x} cy={p.y} r={5} fill={star} opacity={0.1} />
              <Circle cx={p.x} cy={p.y} r={2} fill={star} opacity={0.9} />
            </G>
          ))}
          {/* The North Star, which the two end stars of the bowl point to. */}
          <Line x1={dipper[6]!.x} y1={dipper[6]!.y} x2={north.x} y2={north.y} stroke={line} strokeWidth={0.8} strokeDasharray="1 6" opacity={0.3} />
          <Circle cx={north.x} cy={north.y} r={8} fill={colors.table.stack} opacity={0.14} />
          <Path d={`M${north.x} ${north.y - 8} L${north.x + 1.7} ${north.y - 1.7} L${north.x + 8} ${north.y} L${north.x + 1.7} ${north.y + 1.7} L${north.x} ${north.y + 8} L${north.x - 1.7} ${north.y + 1.7} L${north.x - 8} ${north.y} L${north.x - 1.7} ${north.y - 1.7} Z`} fill={colors.table.stack} opacity={0.95} />
        </G>
        <Rect x={felt.x} y={felt.y} width={felt.w} height={felt.h} rx={r - RAIL} fill="none" stroke={colors.accent} strokeWidth={1.2} opacity={0.55} />
      </Svg>

      {/* The band of aurora light round the rail. Drawn on its own so the whole band can brighten and dim. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: breath }]}>
        <Svg width={w} height={h} style={layer}>
          <Defs>
            <LinearGradient id={ids.edge} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={AURORA[0]} />
              <Stop offset="0.35" stopColor={AURORA[1]} />
              <Stop offset="0.7" stopColor={AURORA[2]} />
              <Stop offset="1" stopColor={AURORA[3]} />
            </LinearGradient>
          </Defs>
          {/* Three strokes, widest and faintest first, make the light bloom past its edge. */}
          <Rect x={x} y={y} width={tw} height={th} rx={r} fill="none" stroke={url(ids.edge)} strokeWidth={10} opacity={0.14} />
          <Rect x={x} y={y} width={tw} height={th} rx={r} fill="none" stroke={url(ids.edge)} strokeWidth={5} opacity={0.32} />
          <Rect x={x} y={y} width={tw} height={th} rx={r} fill="none" stroke={url(ids.edge)} strokeWidth={2} />
          {/* Small lamps set into the stone, taking the colour of the light beside them. */}
          {lamps.map((p, i) => (
            <G key={i}>
              <Circle cx={p.x} cy={p.y} r={4.4} fill={auroraAt(i / lamps.length)} opacity={0.22} />
              <Circle cx={p.x} cy={p.y} r={2} fill={lighten(auroraAt(i / lamps.length), 0.35)} />
            </G>
          ))}
        </Svg>
      </Animated.View>
    </>
  );
}

const CHIP_COLORS = [colors.table.chip, colors.accent, colors.negative];

/** One chip seen from above: a coloured disc with pale edge spots and an inner ring. */
export function ChipIcon(props: { size: number; tone?: number }) {
  const color = CHIP_COLORS[(props.tone ?? 0) % CHIP_COLORS.length]!;
  return (
    <Svg width={props.size} height={props.size} viewBox="0 0 20 20">
      <Circle cx="10" cy="10" r="9.5" fill={darken(color, 0.3)} />
      <Circle cx="10" cy="10" r="8.6" fill={color} />
      <Circle cx="10" cy="10" r="7.2" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeDasharray="3.2 4.35" opacity={0.9} />
      <Circle cx="10" cy="10" r="4.6" fill={lighten(color, 0.18)} stroke={darken(color, 0.25)} strokeWidth="0.8" />
    </Svg>
  );
}

/** A short stack of chips seen from the side: more chips for a bigger bet (measured in big blinds). */
export function ChipStack(props: { bigBlinds: number; size?: number }) {
  const size = props.size ?? 16;
  const count = props.bigBlinds >= 20 ? 4 : props.bigBlinds >= 5 ? 3 : props.bigBlinds >= 2 ? 2 : 1;
  const step = size * 0.2;
  const chipH = size * 0.42;
  const height = chipH + step * (count - 1);
  return (
    <Svg width={size} height={height} viewBox={`0 0 ${size} ${height}`}>
      {Array.from({ length: count }, (_, i) => {
        const color = CHIP_COLORS[i % CHIP_COLORS.length]!;
        const top = height - chipH - i * step;
        return (
          <Rect key={i} x={0.5} y={top} width={size - 1} height={chipH} rx={chipH / 2} fill={color} stroke={darken(color, 0.35)} strokeWidth={0.8} />
        );
      })}
    </Svg>
  );
}
