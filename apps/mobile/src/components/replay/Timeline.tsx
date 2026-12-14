import { useId, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { Moment, ReplayStreet } from '@/lib/replay';
import { STREET_LABEL, potCurve } from '@/lib/replay';
import { colors } from '@/theme';

const HEIGHT = 74;
const TOP = 20;      // Room for the street names and their cards.
const BOTTOM = 8;
const PAD = 12;      // So the first and last markers are not cut off.
const SUIT_GLYPH: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SUIT_COLOR: Record<string, string> = { s: colors.text, h: colors.card.hearts, d: colors.card.diamonds, c: colors.card.clubs };

/** How an action is marked on the line: how big, what colour, filled or hollow. */
function mark(moment: Moment): { r: number; fill: string; stroke: string } | null {
  if (moment.kind !== 'action') return null;
  switch (moment.action) {
    case 'fold': return { r: 3, fill: colors.surface, stroke: colors.textFaint };
    case 'check': return { r: 3, fill: colors.surface, stroke: colors.info };
    case 'call': return { r: 3.5, fill: colors.info, stroke: colors.info };
    case 'allIn': return { r: 6, fill: colors.negative, stroke: colors.surface };
    default: return { r: 5, fill: colors.positive, stroke: colors.surface };
  }
}

/**
 * The whole hand as one picture: the pot growing from left to right, a mark for every action
 * (bigger for a bet or raise, red for an all-in, hollow for a check or fold), and the streets
 * as bands with the cards that came. A gold diamond stands where the hand turned: where a
 * different hand became the favourite. Drag along it, or tap, to move through the hand.
 */
export function Timeline(props: { moments: readonly Moment[]; index: number; onSeek: (index: number) => void; turns?: readonly number[] }) {
  const { moments, index } = props;
  const id = `tl${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [width, setWidth] = useState(0);
  const count = moments.length;
  const x = (i: number) => (count <= 1 ? width / 2 : PAD + ((width - PAD * 2) * i) / (count - 1));
  const curve = potCurve(moments);
  const y = (share: number) => HEIGHT - BOTTOM - share * (HEIGHT - TOP - BOTTOM - 4);
  const seek = (at: number) => {
    if (width <= 0 || count === 0) return;
    const nearest = Math.round(((at - PAD) / Math.max(1, width - PAD * 2)) * (count - 1));
    props.onSeek(Math.max(0, Math.min(count - 1, nearest)));
  };

  // The pot rises in steps: flat until someone puts chips in.
  let line = '';
  curve.forEach((share, i) => { line += i === 0 ? `M${x(0)} ${y(share)}` : ` L${x(i)} ${y(curve[i - 1]!)} L${x(i)} ${y(share)}`; });
  const area = count > 0 ? `${line} L${x(count - 1)} ${HEIGHT - BOTTOM} L${x(0)} ${HEIGHT - BOTTOM} Z` : '';

  // One band per street, from its first moment to the next street's.
  const bands: { street: ReplayStreet; from: number; to: number; cards: string[] }[] = [];
  moments.forEach((moment, i) => {
    const last = bands[bands.length - 1];
    if (!last || last.street !== moment.street) bands.push({ street: moment.street, from: i, to: i, cards: moment.kind === 'street' ? moment.cards : [] });
    else last.to = i;
  });
  const edge = (i: number) => (i <= 0 ? 0 : (x(i - 1) + x(i)) / 2);
  const playhead = count > 0 ? x(index) : 0;

  return (
    <View
      style={styles.wrap} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="adjustable" accessibilityLabel="Hand timeline"
      accessibilityValue={{ min: 0, max: Math.max(0, count - 1), now: index, text: moments[index]?.label }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => props.onSeek(Math.max(0, Math.min(count - 1, index + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}>
      {width > 0 ? (
        <>
          <Svg width={width} height={HEIGHT}>
            <Defs>
              <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.accent} stopOpacity={0.55} />
                <Stop offset="1" stopColor={colors.accent} stopOpacity={0.04} />
              </LinearGradient>
            </Defs>
            {bands.map((band, i) => {
              const left = edge(band.from);
              const right = i === bands.length - 1 ? width : edge(band.to + 1);
              return i % 2 === 1 ? <Rect key={band.street} x={left} y={0} width={right - left} height={HEIGHT} fill={colors.surfaceRaised} opacity={0.7} /> : null;
            })}
            <Path d={area} fill={`url(#${id})`} />
            <Path d={line} stroke={colors.accent} strokeWidth={2} fill="none" strokeLinejoin="round" />
            {/* What is still to come is dimmed. */}
            <Rect x={playhead} y={TOP - 2} width={Math.max(0, width - playhead)} height={HEIGHT - TOP + 2} fill={colors.surface} opacity={0.6} />
            <Line x1={playhead} y1={TOP - 4} x2={playhead} y2={HEIGHT} stroke={colors.text} strokeWidth={2} />
            {moments.map((moment, i) => {
              const dot = mark(moment);
              return dot ? <Circle key={i} cx={x(i)} cy={y(curve[i]!)} r={dot.r} fill={dot.fill} stroke={dot.stroke} strokeWidth={1.5} opacity={i > index ? 0.45 : 1} /> : null;
            })}
            {(props.turns ?? []).map((i) => (
              <Path key={`turn-${i}`} d={`M${x(i)} ${HEIGHT - 13} l5 5 l-5 5 l-5 -5 Z`} fill={colors.positive} stroke={colors.surface} strokeWidth={1} />
            ))}
            <Circle cx={playhead} cy={y(curve[index] ?? 0)} r={7} fill={colors.text} stroke={colors.surface} strokeWidth={2} />
          </Svg>
          {/* Street names, with the cards each one brought, along the top. */}
          {bands.map((band, i) => {
            const left = edge(band.from);
            const right = i === bands.length - 1 ? width : edge(band.to + 1);
            const reached = index >= band.from;
            return (
              <View key={band.street} pointerEvents="none" style={[styles.band, { left, width: right - left }]}>
                {band.cards.length > 0 && right - left > band.cards.length * 17 ? (
                  <Text numberOfLines={1} style={[styles.cards, { opacity: reached ? 1 : 0.4 }]}>
                    {band.cards.map((card) => (
                      <Text key={card} style={{ color: SUIT_COLOR[card[1] ?? 's'] }}>{card[0] === 'T' ? '10' : card[0]}{SUIT_GLYPH[card[1] ?? 's']} </Text>
                    ))}
                  </Text>
                ) : (
                  <Text numberOfLines={1} style={[styles.street, { color: reached ? colors.textDim : colors.textFaint }]}>
                    {right - left > STREET_LABEL[band.street].length * 8 + 6 ? STREET_LABEL[band.street] : STREET_LABEL[band.street].slice(0, 1)}
                  </Text>
                )}
              </View>
            );
          })}
          {/* The part that takes the finger: nothing else is in its way, so the touch is measured from its own edge. */}
          <View
            testID="replay-timeline" style={StyleSheet.absoluteFill}
            onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
            onResponderGrant={(e) => seek(e.nativeEvent.locationX)} onResponderMove={(e) => seek(e.nativeEvent.locationX)} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { height: HEIGHT, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  band: { position: 'absolute', top: 3, alignItems: 'center' },
  street: { fontSize: 10, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' },
  cards: { fontSize: 11, fontWeight: '800' },
});
