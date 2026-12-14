import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { PlayingCard } from '@/components/PlayingCard';
import { ChipIcon } from '@/components/table/Art';
import type { Flight, Point } from '@/lib/tableMotion';
import { colors } from '@/theme';

const NATIVE = Platform.OS !== 'web';

/** Something that appears after a pause: a dealt hand arriving, a card settling. */
export function Arrive(props: { children: ReactNode; delay?: number; duration?: number; from?: 'above' | 'below' | 'flip' }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1, delay: props.delay ?? 0, duration: props.duration ?? 200, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE,
    }).start();
    // Runs once, when the thing first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const transform = props.from === 'flip'
    ? [{ scaleX: progress.interpolate({ inputRange: [0, 1], outputRange: [0.05, 1] }) }]
    : [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [props.from === 'below' ? 14 : -8, 0] }) }];
  return <Animated.View style={{ opacity: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform }}>{props.children}</Animated.View>;
}

/**
 * A card turning over: it shows its back, lifts, turns edge-on, and comes down face up.
 * With a duration of 1 or less (motion switched off) the face is simply shown.
 */
export function Flip(props: { front: ReactNode; back: ReactNode; delay?: number; duration?: number }) {
  const still = (props.duration ?? 320) <= 1;
  const progress = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (still) return;
    Animated.timing(progress, {
      toValue: 1, delay: props.delay ?? 0, duration: props.duration ?? 320, easing: Easing.inOut(Easing.cubic), useNativeDriver: NATIVE,
    }).start();
    // One turn per card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View
      style={{
        transform: [
          { translateY: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -9, 0] }) },
          { scale: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.12, 1] }) },
          { scaleX: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.04, 1] }) },
        ],
      }}>
      <Animated.View style={{ opacity: progress.interpolate({ inputRange: [0, 0.5, 0.501, 1], outputRange: [1, 1, 0, 0] }) }}>{props.back}</Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: [0, 0, 1, 1] }) }]}>{props.front}</Animated.View>
    </Animated.View>
  );
}

/** Pops into place with a small overshoot: an action tag, a reaction, a speech bubble. */
export function Pop(props: { children: ReactNode; still?: boolean }) {
  const progress = useRef(new Animated.Value(props.still ? 1 : 0)).current;
  useEffect(() => {
    if (props.still) return;
    Animated.timing(progress, { toValue: 1, duration: 260, easing: Easing.out(Easing.back(2)), useNativeDriver: NATIVE }).start();
    // Once, when it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View style={{ opacity: progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }), transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] }}>
      {props.children}
    </Animated.View>
  );
}

/**
 * The lights going down over the table for a showdown, and coming back up. Whatever is to stay
 * lit is drawn above it. Touches pass through.
 */
export function Veil(props: { on: boolean; duration: number }) {
  const shade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(shade, { toValue: props.on ? 1 : 0, duration: Math.max(1, props.duration), easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }).start();
  }, [props.on, props.duration, shade]);
  return <Animated.View testID="showdown-veil" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.veil, { opacity: shade }]} />;
}

/** Something stepping forward: it grows and moves a little while `on`, and settles back after. */
export function StandOut(props: { on: boolean; scale: number; dx?: number; dy?: number; duration: number; children: ReactNode }) {
  const out = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(out, { toValue: props.on ? 1 : 0, duration: Math.max(1, props.duration), easing: Easing.out(Easing.back(1.6)), useNativeDriver: NATIVE }).start();
  }, [props.on, props.duration, out]);
  return (
    <Animated.View style={{ transform: [
      { translateX: out.interpolate({ inputRange: [0, 1], outputRange: [0, props.dx ?? 0] }) },
      { translateY: out.interpolate({ inputRange: [0, 1], outputRange: [0, props.dy ?? 0] }) },
      { scale: out.interpolate({ inputRange: [0, 1], outputRange: [1, props.scale] }) },
    ] }}>
      {props.children}
    </Animated.View>
  );
}

/** Rises and fades: the amount a winner just collected. */
export function FloatUp(props: { children: ReactNode; delay?: number }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, delay: props.delay ?? 0, duration: 1900, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }).start();
    // Once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        opacity: progress.interpolate({ inputRange: [0, 0.08, 0.7, 1], outputRange: [0, 1, 1, 0] }),
        transform: [
          { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -38] }) },
          { scale: progress.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0.6, 1.15, 1] }) },
        ],
      }}>
      {props.children}
    </Animated.View>
  );
}

const SPARKS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2 + (i % 2) * 0.2;
  const reach = i % 2 === 0 ? 46 : 32;
  return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, size: i % 3 === 0 ? 7 : 5, pale: i % 2 === 1 };
});

/** A ring of sparks thrown out from a point: a pot won. */
export function Burst(props: { delay?: number }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, delay: props.delay ?? 0, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
    // Once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 0, height: 0 }}>
      {SPARKS.map((spark, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute', left: -spark.size / 2, top: -spark.size / 2, width: spark.size, height: spark.size, borderRadius: 1.5,
            backgroundColor: spark.pale ? colors.card.face : colors.positive,
            opacity: progress.interpolate({ inputRange: [0, 0.05, 0.6, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, spark.x] }) },
              { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, spark.y] }) },
              { rotate: '45deg' },
              { scale: progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.4, 1.2, 0.6] }) },
            ],
          }} />
      ))}
    </View>
  );
}

/** A soft pulsing outline: steady round the player to act, three beats for a winner. */
export function Glow(props: { color: string; repeat: number | 'forever'; radius?: number }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const beat = Animated.sequence([
      Animated.timing(progress, { toValue: 1, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
      Animated.timing(progress, { toValue: 0, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
    ]);
    const running = Animated.loop(beat, props.repeat === 'forever' ? undefined : { iterations: props.repeat });
    running.start();
    return () => running.stop();
  }, [progress, props.repeat]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.glow, {
        borderColor: props.color, borderRadius: props.radius ?? 14,
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.1, 0.85] }),
        transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] }) }],
      }]} />
  );
}

const ARC = [0, 0.25, 0.5, 0.75, 1];

/** Something sent across the table from one player to another: it flies in an arc, spinning, and bursts where it lands. */
export function Throw(props: { from: Point; to: Point; glyph: string; still?: boolean }) {
  const flight = useRef(new Animated.Value(0)).current;
  const hit = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.timing(flight, { toValue: 1, duration: props.still ? 1 : 620, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
      Animated.timing(hit, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }),
    ]).start();
    // One flight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { from, to } = props;
  const height = 60 + Math.abs(to.x - from.x) * 0.12;
  // A parabola through five points: straight along the ground, up and over in the air.
  const ys = ARC.map((t) => from.y + (to.y - from.y) * t - height * 4 * t * (1 - t));
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', left: -20, top: -20, width: 40, height: 40, alignItems: 'center', justifyContent: 'center',
        opacity: hit.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1, 0] }),
        transform: [
          { translateX: flight.interpolate({ inputRange: [0, 1], outputRange: [from.x, to.x] }) },
          { translateY: flight.interpolate({ inputRange: ARC, outputRange: ys }) },
          { rotate: flight.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
          { scale: hit.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 1.9, 1.5] }) },
        ],
      }}>
      <Text style={styles.throwGlyph}>{props.glyph}</Text>
    </Animated.View>
  );
}

function FlightView(props: { flight: Flight; onDone: (id: string) => void }) {
  const { flight } = props;
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1, delay: flight.delay, duration: Math.max(1, flight.duration), easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE,
    }).start(() => props.onDone(flight.id));
    // One journey per flight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const size = flight.kind === 'card' ? { w: 18, h: 25 } : flight.kind === 'pot' ? { w: 34, h: 28 } : { w: 16, h: 16 };
  // Invisible while it waits its turn, then visible for the journey.
  const opacity = progress.interpolate({ inputRange: [0, 0.02, flight.fadeOut ? 0.8 : 1, 1], outputRange: [0, 1, 1, flight.fadeOut ? 0 : 1] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', left: -size.w / 2, top: -size.h / 2, width: size.w, height: size.h, opacity,
        transform: [
          { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [flight.from.x, flight.to.x] }) },
          { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [flight.from.y, flight.to.y] }) },
          // A dealt card spins as it crosses the felt.
          { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: [flight.kind === 'card' ? '-200deg' : '0deg', '0deg'] }) },
        ],
      }}>
      {flight.kind === 'card' ? <PlayingCard card={null} width={18} />
        : flight.kind === 'pot' ? (
          <>
            <View style={{ position: 'absolute', left: 0, top: 10 }}><ChipIcon size={18} tone={0} /></View>
            <View style={{ position: 'absolute', left: 16, top: 10 }}><ChipIcon size={18} tone={1} /></View>
            <View style={{ position: 'absolute', left: 8, top: 0 }}><ChipIcon size={18} tone={2} /></View>
          </>
        ) : <ChipIcon size={16} />}
    </Animated.View>
  );
}

/** Lies over the whole table and draws whatever is in the air. Touches pass straight through it. */
export function FlightLayer(props: { flights: Flight[]; onDone: (id: string) => void }) {
  return (
    <View testID="flights" style={StyleSheet.absoluteFill} pointerEvents="none">
      {props.flights.map((flight) => <FlightView key={flight.id} flight={flight} onDone={props.onDone} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { position: 'absolute', left: -3, right: -3, top: -3, bottom: -3, borderWidth: 3 },
  veil: { backgroundColor: 'rgba(2,5,14,0.78)', zIndex: 5 },
  throwGlyph: { fontSize: 26, lineHeight: 32, textAlign: 'center' },
});
