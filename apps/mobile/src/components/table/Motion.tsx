import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import type { Flight } from '@/lib/tableMotion';
import { colors } from '@/theme';

const NATIVE = Platform.OS !== 'web';

/** Something that appears after a pause: a dealt hand arriving, a card settling, a hand turned face up. */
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
    : [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [props.from === 'below' ? 10 : -8, 0] }) }];
  return <Animated.View style={{ opacity: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform }}>{props.children}</Animated.View>;
}

/** A soft pulsing outline laid over a seat plate: steady for the player to act, three beats for a winner. */
export function Glow(props: { color: string; repeat: number | 'forever' }) {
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
        borderColor: props.color,
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0.9] }),
        transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }],
      }]} />
  );
}

function Chip(props: { size: number; left?: number; top?: number }) {
  return (
    <View style={[styles.chip, { width: props.size, height: props.size, borderRadius: props.size / 2, left: props.left ?? 0, top: props.top ?? 0 }]}>
      <View style={[styles.chipInner, { borderRadius: props.size / 2 }]} />
    </View>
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
  const size = flight.kind === 'card' ? { w: 16, h: 22 } : flight.kind === 'pot' ? { w: 30, h: 24 } : { w: 16, h: 16 };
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
        ],
      }}>
      {flight.kind === 'card' ? <View style={styles.cardBack} />
        : flight.kind === 'pot' ? <><Chip size={16} left={0} top={8} /><Chip size={16} left={14} top={8} /><Chip size={16} left={7} top={0} /></>
          : <Chip size={16} />}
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
  glow: { position: 'absolute', left: -3, right: -3, top: -3, bottom: -3, borderRadius: 14, borderWidth: 3 },
  chip: { position: 'absolute', backgroundColor: colors.table.chip, borderWidth: 1, borderColor: colors.table.chipEdge, alignItems: 'center', justifyContent: 'center' },
  chipInner: { width: '55%', height: '55%', borderWidth: 1.5, borderColor: colors.card.face, opacity: 0.85 },
  cardBack: { flex: 1, borderRadius: 3, backgroundColor: colors.card.back, borderWidth: 1.5, borderColor: colors.card.backEdge },
});
