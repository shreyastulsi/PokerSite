import Svg, { Circle, Defs, Ellipse, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { darken, lighten } from '@/lib/colorMix';
import { colors } from '@/theme';

/** Where the table sits inside the space it is given, as fractions of that space. Seats and bets are placed around it. */
export const TABLE_INSET = { x: 0.11, y: 0.09 } as const;
const RAIL = 11;

/** The table itself: a padded rail round a felt that is lighter in the middle, with a soft light behind it. */
export function TableArt(props: { width: number; height: number }) {
  const { width: w, height: h } = props;
  if (w === 0 || h === 0) return null;
  const x = w * TABLE_INSET.x;
  const y = h * TABLE_INSET.y;
  const tw = w - 2 * x;
  const th = h - 2 * y;
  const r = Math.min(tw, th) / 2;
  return (
    <Svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <Defs>
        <RadialGradient id="ta-glow" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={colors.accent} stopOpacity={0.3} />
          <Stop offset="0.7" stopColor={colors.accent} stopOpacity={0.08} />
          <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id="ta-rail" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={lighten(colors.table.rail, 0.3)} />
          <Stop offset="0.45" stopColor={colors.table.rail} />
          <Stop offset="1" stopColor={darken(colors.table.rail, 0.35)} />
        </LinearGradient>
        <RadialGradient id="ta-felt" cx="50%" cy="42%" r="62%">
          <Stop offset="0" stopColor={lighten(colors.table.felt, 0.2)} />
          <Stop offset="0.6" stopColor={colors.table.felt} />
          <Stop offset="1" stopColor={colors.table.feltEdge} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={w / 2} cy={h / 2} rx={w * 0.62} ry={h * 0.56} fill="url(#ta-glow)" />
      {/* Two soft layers stand in for a shadow under the table. */}
      <Rect x={x - 3} y={y + 5} width={tw + 6} height={th + 6} rx={r + 3} fill="#000000" opacity={0.12} />
      <Rect x={x} y={y + 6} width={tw} height={th} rx={r} fill="#000000" opacity={0.2} />
      <Rect x={x} y={y} width={tw} height={th} rx={r} fill="url(#ta-rail)" />
      <Rect x={x + 1.5} y={y + 1.5} width={tw - 3} height={th - 3} rx={r - 1.5} fill="none" stroke="#FFFFFF" strokeWidth={1.5} opacity={0.28} />
      <Rect x={x + RAIL} y={y + RAIL} width={tw - 2 * RAIL} height={th - 2 * RAIL} rx={r - RAIL} fill="url(#ta-felt)" stroke={colors.table.feltEdge} strokeWidth={3} />
      {/* The betting line. */}
      <Rect x={x + RAIL + 20} y={y + RAIL + 20} width={tw - 2 * RAIL - 40} height={th - 2 * RAIL - 40} rx={r - RAIL - 20} fill="none" stroke={colors.table.plateBorder} strokeWidth={1.5} opacity={0.22} />
    </Svg>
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
