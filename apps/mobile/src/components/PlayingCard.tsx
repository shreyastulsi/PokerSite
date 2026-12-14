import { useEffect, useId, useRef } from 'react';
import { Animated, Easing, Platform, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { Card } from '@poker/protocol';
import { darken, lighten } from '@/lib/colorMix';
import { colors } from '@/theme';

const NATIVE = Platform.OS !== 'web';
const SUIT_COLOR: Record<string, string> = {
  s: colors.card.spades, h: colors.card.hearts, d: colors.card.diamonds, c: colors.card.clubs,
};
const SUIT_NAME: Record<string, string> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const RANK_NAME: Record<string, string> = { T: '10', J: 'Jack', Q: 'Queen', K: 'King', A: 'Ace' };

/** The four suits, drawn here (in a 100 by 100 box) so they look the same on every phone. */
const SUIT_PATH: Record<string, string> = {
  h: 'M50 90 C22 66 8 48 8 31 C8 17 19 8 31 8 C39 8 46 12 50 20 C54 12 61 8 69 8 C81 8 92 17 92 31 C92 48 78 66 50 90 Z',
  d: 'M50 4 Q66 30 90 50 Q66 70 50 96 Q34 70 10 50 Q34 30 50 4 Z',
  s: 'M50 5 C50 5 10 38 10 61 C10 74 20 82 31 82 C38 82 44 79 47 74 C46 83 43 90 37 96 L63 96 C57 90 54 83 53 74 C56 79 62 82 69 82 C80 82 90 74 90 61 C90 38 50 5 50 5 Z',
  c: 'M50 6 C62 6 71 15 71 27 C71 33 69 38 65 42 C68 41 71 40 74 40 C86 40 95 49 95 61 C95 73 86 82 74 82 C65 82 58 78 54 71 C55 81 58 90 63 96 L37 96 C42 90 45 81 46 71 C42 78 35 82 26 82 C14 82 5 73 5 61 C5 49 14 40 26 40 C29 40 32 41 35 42 C31 38 29 33 29 27 C29 15 38 6 50 6 Z',
};

/** Ids inside a drawing are shared by the whole page on the web, so every drawing makes up its own. */
const useArtId = () => `pc${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

function Suit(props: { suit: string; size: number }) {
  const id = useArtId();
  const color = SUIT_COLOR[props.suit] ?? colors.card.spades;
  return (
    <Svg width={props.size} height={props.size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0.6" y2="1">
          <Stop offset="0" stopColor={lighten(color, 0.28)} />
          <Stop offset="0.5" stopColor={color} />
          <Stop offset="1" stopColor={darken(color, 0.18)} />
        </LinearGradient>
      </Defs>
      <Path d={SUIT_PATH[props.suit] ?? SUIT_PATH.s!} fill={`url(#${id})`} />
    </Svg>
  );
}

/** A band of light that crosses the card: once when it lands, or every few seconds for the cards in your hand. */
function Sheen(props: { width: number; height: number; mode: 'once' | 'loop'; delay: number }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const sweep = Animated.timing(progress, { toValue: 1, duration: 750, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE });
    const running = props.mode === 'loop'
      ? Animated.loop(Animated.sequence([Animated.delay(props.delay), sweep, Animated.delay(4200)]))
      : Animated.sequence([Animated.delay(props.delay), sweep]);
    running.start();
    return () => running.stop();
  }, [progress, props.mode, props.delay]);
  const band = Math.max(8, props.width * 0.38);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', top: -props.height * 0.25, left: 0, width: band, height: props.height * 1.5,
        backgroundColor: '#FFFFFF', opacity: progress.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: [0, 0.5, 0.5, 0] }),
        transform: [
          { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-band * 1.6, props.width + band * 0.6] }) },
          { rotate: '20deg' },
        ],
      }} />
  );
}

/**
 * One playing card, face up or face down. A four-colour deck: each suit has its own colour so
 * flushes read at a glance. The face is glossy, with a soft shadow under the card.
 *
 * `shine` sends a band of light across the face. `highlight` rings the card (a winning hand).
 */
export function PlayingCard(props: {
  card: Card | null; width?: number; dimmed?: boolean; highlight?: boolean; shine?: 'once' | 'loop'; shineDelay?: number;
}) {
  const id = useArtId();
  const width = props.width ?? 44;
  const height = Math.round(width * 1.4);
  const corner = Math.max(3, width * 0.13);
  // The drawing box is 100 wide; the corner radius is given in those units.
  const rx = (corner / width) * 100;
  const detailed = width >= 30;
  const frame = {
    width, height, borderRadius: corner, overflow: 'hidden' as const,
    boxShadow: props.highlight ? `0 0 ${Math.round(width * 0.3)}px ${colors.positive}` : `0 ${Math.max(1, Math.round(width * 0.04))}px ${Math.round(width * 0.14)}px rgba(0,0,0,0.35)`,
  };

  if (!props.card) {
    return (
      <View accessibilityLabel="Face-down card" style={frame}>
        <Svg width={width} height={height} viewBox="0 0 100 140">
          <Defs>
            <LinearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={lighten(colors.card.back, 0.22)} />
              <Stop offset="0.55" stopColor={colors.card.back} />
              <Stop offset="1" stopColor={darken(colors.card.back, 0.28)} />
            </LinearGradient>
            <LinearGradient id={`${id}g`} x1="0" y1="0" x2="0.7" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.5} />
              <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="140" rx={rx} fill={`url(#${id}b)`} />
          <Rect x="5" y="5" width="90" height="130" rx={Math.max(2, rx - 4)} fill="none" stroke={colors.card.backEdge} strokeWidth={detailed ? 3 : 7} opacity={0.9} />
          {detailed ? (
            <>
              <Rect x="13" y="13" width="74" height="114" rx={Math.max(2, rx - 8)} fill="none" stroke={colors.card.backEdge} strokeWidth="1.5" opacity={0.45} />
              {/* A six-armed ice crystal, our own mark. */}
              <Path
                d="M50 38 L50 102 M22.3 54 L77.7 86 M22.3 86 L77.7 54 M50 48 L43 42 M50 48 L57 42 M50 92 L43 98 M50 92 L57 98 M31 59 L22.5 62 M31 59 L29.5 50 M69 81 L77.5 78 M69 81 L70.5 90 M31 81 L22.5 78 M31 81 L29.5 90 M69 59 L77.5 62 M69 59 L70.5 50"
                stroke={colors.card.backEdge} strokeWidth="4" strokeLinecap="round" fill="none" opacity={0.92} />
              <Circle cx="50" cy="70" r="6" fill={colors.card.backEdge} />
            </>
          ) : null}
          <Path d={`M0 ${rx} Q0 0 ${rx} 0 L78 0 L0 92 Z`} fill={`url(#${id}g)`} />
        </Svg>
      </View>
    );
  }

  const rank = props.card[0] ?? '?';
  const suit = props.card[1] ?? 's';
  const color = SUIT_COLOR[suit] ?? colors.card.spades;
  const label = rank === 'T' ? '10' : rank;
  return (
    <View
      accessibilityLabel={`${RANK_NAME[rank] ?? rank} of ${SUIT_NAME[suit] ?? suit}`}
      style={[frame, { opacity: props.dimmed ? 0.45 : 1 }]}>
      <Svg width={width} height={height} viewBox="0 0 100 140" style={{ position: 'absolute', left: 0, top: 0 }}>
        <Defs>
          <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" />
            <Stop offset="0.6" stopColor={colors.card.face} />
            <Stop offset="1" stopColor={darken(colors.card.face, 0.12)} />
          </LinearGradient>
        </Defs>
        <Rect x="0.75" y="0.75" width="98.5" height="138.5" rx={rx} fill={`url(#${id}f)`} stroke={props.highlight ? colors.positive : colors.card.edge} strokeWidth={props.highlight ? 4 : 1.5} />
      </Svg>
      {detailed ? (
        <>
          <View style={{ position: 'absolute', left: width * 0.09, top: width * 0.04, alignItems: 'center' }}>
            <Text style={{ color, fontWeight: '800', fontSize: width * 0.44, lineHeight: width * 0.5, letterSpacing: label.length > 1 ? -width * 0.04 : 0 }}>{label}</Text>
            <Suit suit={suit} size={width * 0.27} />
          </View>
          <View style={{ position: 'absolute', right: width * 0.08, bottom: width * 0.09 }}>
            <Suit suit={suit} size={width * 0.52} />
          </View>
        </>
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color, fontWeight: '800', fontSize: width * 0.5, lineHeight: width * 0.56, letterSpacing: label.length > 1 ? -width * 0.05 : 0 }}>{label}</Text>
          <Suit suit={suit} size={width * 0.42} />
        </View>
      )}
      {props.shine ? <Sheen width={width} height={height} mode={props.shine} delay={props.shineDelay ?? 0} /> : null}
    </View>
  );
}
