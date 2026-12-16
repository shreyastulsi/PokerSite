import { useEffect, useId, useMemo, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { ClipPath, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { alpha } from '@/lib/colorMix';
import { curtain, flakes, scatter, twinklers, useWeather, type Flake, type Twinkler } from '@/lib/weather';
import { colors, themeName } from '@/theme';

/**
 * The moving sky. Light theme: snow. Dark theme: the northern lights shifting, stars that twinkle
 * and now and then a shooting star. The artwork never takes a touch, and the moving particles
 * are not mounted when the weather is switched off.
 */
const NATIVE = Platform.OS !== 'web';

function FlakeView(props: { flake: Flake; width: number; height: number; melt: boolean }) {
  const { flake } = props;
  const { size } = flake;
  const [fall] = useState(() => new Animated.Value(flake.start));
  useEffect(() => {
    // The first fall starts part of the way down; after that each flake falls the whole way, again and again.
    const whole = Animated.loop(Animated.timing(fall, { toValue: 1, duration: flake.fallMs, easing: Easing.linear, useNativeDriver: NATIVE, isInteraction: false }));
    const first = Animated.timing(fall, { toValue: 1, duration: flake.fallMs * (1 - flake.start), easing: Easing.linear, useNativeDriver: NATIVE, isInteraction: false });
    first.start(({ finished }) => { if (finished) { fall.setValue(0); whole.start(); } });
    return () => { first.stop(); whole.stop(); };
  }, [fall, flake.fallMs, flake.start]);
  return (
    <Animated.View
      style={{
        position: 'absolute', left: flake.x * props.width, top: -8, width: size, height: size, borderRadius: size / 2,
        // White. By day it sits in a soft blue haze so a flake still shows where it crosses white ice; at night it glows a little.
        backgroundColor: '#FFFFFF',
        boxShadow: themeName === 'dark'
          ? `0 0 ${Math.round(size * 1.2)}px ${alpha(colors.sky.star, 0.5)}`
          : `0 0 ${Math.round(size * 0.9)}px ${alpha(colors.sky.ribbonC, 0.55)}`,
        // Under a sky that fades into the page, the snow melts away before it reaches the text.
        opacity: fall.interpolate({ inputRange: [0, 0.06, props.melt ? 0.55 : 0.92, props.melt ? 0.85 : 1], outputRange: [0, flake.opacity, flake.opacity, 0], extrapolate: 'clamp' }),
        transform: [
          { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [0, props.height + 16] }) },
          { translateX: fall.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, flake.sway, 0, -flake.sway, 0] }) },
        ],
      }} />
  );
}

/** Snow over an area. `layered` is the lobby's: mostly distant powder, with the few larger flakes kept to the outer edges, off the cards. */
export function Snow(props: { width: number; height: number; count?: number; melt?: boolean; layered?: boolean }) {
  const count = props.count ?? 26;
  const list = useMemo(() => {
    const snow = flakes(count);
    if (!props.layered) return snow;
    return snow.map((flake, i) => {
      const near = i % 6 === 0;
      const edge = scatter(i, 19) * 0.14;
      return {
        ...flake,
        x: near ? (i % 12 === 0 ? edge : 1 - edge) : flake.x,
        size: flake.size * (near ? 0.9 : 0.68),
        opacity: flake.opacity * (near ? 0.85 : 0.72),
        fallMs: flake.fallMs * (near ? 1.25 : 1.6),
      };
    });
  }, [count, props.layered]);
  if (props.width === 0 || props.height === 0) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} testID="weather-snow">
      {list.map((flake, i) => <FlakeView key={i} flake={flake} width={props.width} height={props.height} melt={!!props.melt} />)}
    </View>
  );
}

const ribbons = [
  'M-5 25 C12 9 24 34 41 29 S63 9 77 16 S91 37 105 23',
  'M-5 34 C10 34 24 43 39 37 S56 23 69 25 S88 34 105 16',
];
/** The same two hems as curves ([start, control, control, end] per piece), so each ray can stand on the hem. */
const hems: readonly (readonly (readonly [number, number])[])[][] = [
  [[[-5, 25], [12, 9], [24, 34], [41, 29]], [[41, 29], [58, 24], [63, 9], [77, 16]], [[77, 16], [91, 23], [91, 37], [105, 23]]],
  [[[-5, 34], [10, 34], [24, 43], [39, 37]], [[39, 37], [54, 31], [56, 23], [69, 25]], [[69, 25], [82, 27], [88, 34], [105, 16]]],
];
/** How far down the hem is at `x`. */
function hemAt(ribbon: number, x: number): number {
  let best = 0; let gap = Infinity;
  for (const [a, b, c, d] of hems[ribbon]) {
    for (let step = 0; step <= 16; step++) {
      const t = step / 16; const u = 1 - t;
      const px = u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0];
      if (Math.abs(px - x) < gap) {
        gap = Math.abs(px - x);
        best = u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1];
      }
    }
  }
  return best;
}
const curtainCaps = [
  'L105 0 C91 12 83 -5 69 -3 S51 10 39 11 S7 -5 -5 4 Z',
  'L105 -6 C87 8 80 7 65 6 S46 14 36 17 S5 6 -5 10 Z',
];

/** A smooth hem with the rays of the lights standing on it: each ray is brightest at the hem and fades upward into violet. */
function Curtain(props: { back?: boolean }) {
  const { ribbonA, ribbonB, ribbonC } = colors.sky;
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ribbonIndex = props.back ? 1 : 0;
  const hem = ribbons[ribbonIndex];
  const shape = hem + curtainCaps[ribbonIndex];
  const rays = useMemo(() => curtain(props.back ? 23 : 0, 44).map((ray) => ({ ...ray, foot: hemAt(ribbonIndex, ray.x + ray.width / 2) + 1.5 })), [props.back, ribbonIndex]);
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={`curtain${id}`} x1="0" y1="0" x2="0.16" y2="1">
          <Stop offset="0" stopColor={ribbonC} stopOpacity={0} />
          <Stop offset="0.34" stopColor={ribbonB} stopOpacity={0.28} />
          <Stop offset="0.74" stopColor={props.back ? ribbonB : ribbonA} stopOpacity={0.57} />
          <Stop offset="1" stopColor={ribbonA} stopOpacity={0.21} />
        </LinearGradient>
        <LinearGradient id={`hem${id}`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={ribbonA} stopOpacity={0.15} />
          <Stop offset="0.25" stopColor={props.back ? ribbonB : ribbonA} stopOpacity={0.79} />
          <Stop offset="0.52" stopColor={ribbonB} stopOpacity={0.24} />
          <Stop offset="0.77" stopColor={ribbonA} stopOpacity={0.74} />
          <Stop offset="1" stopColor={ribbonB} stopOpacity={0.45} />
        </LinearGradient>
        <LinearGradient id={`ray${id}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={ribbonC} stopOpacity={0} />
          <Stop offset="0.4" stopColor={ribbonB} stopOpacity={0.38} />
          <Stop offset="0.82" stopColor={ribbonA} stopOpacity={0.7} />
          <Stop offset="1" stopColor={ribbonA} stopOpacity={0.95} />
        </LinearGradient>
        <ClipPath id={`curtainClip${id}`}><Path d={shape} /></ClipPath>
      </Defs>
      <Path d={hem} fill="none" stroke={`url(#hem${id})`} strokeWidth={8} opacity={0.09} />
      <Path d={hem} fill="none" stroke={`url(#hem${id})`} strokeWidth={4} opacity={0.19} />
      <Path d={shape} fill={`url(#curtain${id})`} />
      <G clipPath={`url(#curtainClip${id})`}>
        {rays.map((ray) => (
          <Rect key={ray.x} x={ray.x} y={ray.foot - ray.height} width={ray.width * 0.82} height={ray.height}
            fill={`url(#ray${id})`} opacity={ray.strength * (props.back ? 0.5 : 0.8)} />
        ))}
      </G>
      <Path d={hem} fill="none" stroke={`url(#hem${id})`} strokeWidth={1.25} opacity={0.46} />
      <Path d={hem} fill="none" stroke={`url(#hem${id})`} strokeWidth={0.36} opacity={0.62} />
    </Svg>
  );
}

/** Both ribbons stay visible when still. In motion their layers drift and brighten independently. */
export function Lights(props: { moving: boolean }) {
  const [tide] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!props.moving) { tide.setValue(0); return; }
    const running = Animated.loop(Animated.sequence([
      Animated.timing(tide, { toValue: 1, duration: 8500, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE, isInteraction: false }),
      Animated.timing(tide, { toValue: 0, duration: 8500, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE, isInteraction: false }),
    ]));
    running.start();
    return () => running.stop();
  }, [tide, props.moving]);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <Animated.View
        style={[styles.curtain, {
          opacity: tide.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0.75] }),
          transform: [{ translateX: tide.interpolate({ inputRange: [0, 1], outputRange: [5, -8] }) }],
        }]}>
        <Curtain back />
      </Animated.View>
      <Animated.View
        style={[styles.curtain, {
          opacity: tide.interpolate({ inputRange: [0, 1], outputRange: [0.86, 0.68] }),
          transform: [
            { translateX: tide.interpolate({ inputRange: [0, 1], outputRange: [-7, 7] }) },
            { scaleY: tide.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1.08] }) },
          ],
        }]}>
        <Curtain />
      </Animated.View>
    </View>
  );
}

function TwinkleView(props: { star: Twinkler }) {
  const { star } = props;
  const [glow] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const running = Animated.loop(Animated.sequence([
      Animated.delay(star.delayMs),
      Animated.timing(glow, { toValue: 1, duration: star.periodMs / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE, isInteraction: false }),
      Animated.timing(glow, { toValue: 0, duration: star.periodMs / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE, isInteraction: false }),
    ]));
    running.start();
    return () => running.stop();
  }, [glow, star.delayMs, star.periodMs]);
  return (
    <Animated.View
      style={{
        position: 'absolute', left: `${star.x * 100}%`, top: `${star.y * 100}%`, width: star.size, height: star.size, borderRadius: star.size / 2,
        backgroundColor: colors.sky.star,
        opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.15, 1] }),
        transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.35] }) }],
      }} />
  );
}

/** A streak across the top of the sky every several seconds. */
function ShootingStar(props: { width: number; everyMs: number }) {
  const [run] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const running = Animated.loop(Animated.sequence([
      Animated.delay(props.everyMs),
      Animated.timing(run, { toValue: 1, duration: 850, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE, isInteraction: false }),
      Animated.timing(run, { toValue: 0, duration: 1, useNativeDriver: NATIVE, isInteraction: false }),
    ]));
    running.start();
    return () => running.stop();
  }, [run, props.everyMs]);
  const reach = Math.min(190, props.width * 0.5);
  return (
    <Animated.View
      style={{
        position: 'absolute', left: props.width * 0.78, top: 14, width: 54, height: 2, borderRadius: 1,
        opacity: run.interpolate({ inputRange: [0, 0.1, 0.7, 1], outputRange: [0, 1, 0.8, 0] }),
        transform: [
          { translateX: run.interpolate({ inputRange: [0, 1], outputRange: [0, -reach] }) },
          { translateY: run.interpolate({ inputRange: [0, 1], outputRange: [0, reach * 0.42] }) },
          { rotate: '-23deg' },
        ],
      }}>
      {/* Bright at the head (the left end, the way it travels), fading along the tail. */}
      <View style={{ position: 'absolute', left: 0, top: -1, width: 4, height: 4, borderRadius: 2, backgroundColor: colors.sky.star }} />
      <View style={{ position: 'absolute', left: 2, top: 0, width: 20, height: 2, borderRadius: 1, backgroundColor: alpha(colors.sky.star, 0.8) }} />
      <View style={{ position: 'absolute', left: 20, top: 0.25, width: 34, height: 1.5, borderRadius: 1, backgroundColor: alpha(colors.sky.star, 0.3) }} />
    </Animated.View>
  );
}

/** Twinkling stars and a shooting star over an area. `rim` keeps the stars to the edges, clear of a table in the middle. */
export function Stars(props: { width: number; count?: number; rim?: boolean; everyMs?: number; shooting?: boolean }) {
  const list = useMemo(() => twinklers(props.count ?? 9, props.rim), [props.count, props.rim]);
  if (props.width === 0) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} testID="weather-stars">
      {list.map((star, i) => <TwinkleView key={i} star={star} />)}
      {props.shooting === false ? null : <ShootingStar width={props.width} everyMs={props.everyMs ?? 9000} />}
    </View>
  );
}

/** The air stays in view while the lobby landscape and tables scroll: snow in both themes, with a few stars at night. */
export function LobbyWeather() {
  const moving = useWeather();
  const [size, setSize] = useState({ width: 0, height: 0 });
  if (!moving) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="weather-through"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      {themeName === 'dark' ? <Stars width={size.width} count={11} rim shooting={false} /> : null}
      <Snow width={size.width} height={size.height} count={themeName === 'dark' ? 24 : 30} layered />
    </View>
  );
}

const styles = StyleSheet.create({
  // Wider than the sky, so a curtain sliding sideways never shows its end.
  curtain: { position: 'absolute', left: -12, right: -12, top: 0, bottom: 0 },
});
