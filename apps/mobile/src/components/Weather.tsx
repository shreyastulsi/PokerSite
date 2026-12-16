import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Defs, Ellipse, G, Line, LinearGradient, Path, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Blizzard } from '@/components/Blizzard';
import { IceCave } from '@/components/IceCave';
import { blizzardLook, iceLook } from '@/iceLooks';
import { alpha } from '@/lib/colorMix';
import { curtain, flakes, scatter, twinklers, useWeather, type Flake, type Twinkler } from '@/lib/weather';
import { colors, themeName } from '@/theme';

/**
 * The moving sky. Light theme: snow. Dark theme: the northern lights shifting, stars that twinkle
 * and now and then a shooting star, and on the home screen snow as well. Everything here is decoration that nothing depends on; it never
 * takes a touch, and it is not mounted at all when the weather is switched off.
 */
const NATIVE = Platform.OS !== 'web';

function FlakeView(props: { flake: Flake; width: number; height: number; melt: boolean }) {
  const { flake } = props;
  const { size } = flake;
  const fall = useRef(new Animated.Value(flake.start)).current;
  useEffect(() => {
    // The first fall starts part of the way down; after that each flake falls the whole way, again and again.
    const whole = Animated.loop(Animated.timing(fall, { toValue: 1, duration: flake.fallMs, easing: Easing.linear, useNativeDriver: NATIVE }));
    const first = Animated.timing(fall, { toValue: 1, duration: flake.fallMs * (1 - flake.start), easing: Easing.linear, useNativeDriver: NATIVE });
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
        opacity: fall.interpolate({ inputRange: [0, 0.06, props.melt ? 0.55 : 0.92, props.melt ? 0.85 : 1, 1], outputRange: [0, flake.opacity, flake.opacity, 0, 0] }),
        transform: [
          { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [0, props.height + 16] }) },
          { translateX: fall.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, flake.sway, 0, -flake.sway, 0] }) },
        ],
      }} />
  );
}

/**
 * Snow over an area of the given size. `melt` fades each flake out partway down. `layered` is the home screen's:
 * mostly fine, distant powder, with the few larger flakes kept to the outer edges so they stay off the cards.
 */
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

/** One curtain of rays, drawn once. It is the view around it that moves. */
function Curtain(props: { phase: number }) {
  const rays = useMemo(() => curtain(props.phase), [props.phase]);
  const { ribbonA, ribbonB, ribbonC } = colors.sky;
  // Its own name for the gradient: two curtains, or two screens, must not share one.
  const ray = `ray${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const fill = `url(#${ray})`;
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
      <Defs>
        {/* One ray: nothing at the top, violet, then the bright lower edge. */}
        <LinearGradient id={ray} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={ribbonC} stopOpacity={0} />
          <Stop offset="0.3" stopColor={ribbonB} stopOpacity={0.42} />
          <Stop offset="0.72" stopColor={ribbonA} stopOpacity={0.62} />
          <Stop offset="0.96" stopColor={ribbonA} stopOpacity={0.95} />
          <Stop offset="1" stopColor={ribbonA} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      {rays.filter((_, i) => i % 2 === 0).map((r, i) => (
        <Rect key={`back-${i}`} x={r.x + 2} y={r.lower - r.height - 9} width={r.width * 2} height={r.height * 0.8} fill={fill} opacity={r.strength * 0.28} />
      ))}
      {rays.map((r, i) => (
        <Rect key={`ray-${i}`} x={r.x} y={r.lower - r.height} width={r.width} height={r.height} fill={fill} opacity={r.strength} />
      ))}
    </Svg>
  );
}

/**
 * The northern lights. Still, it is one curtain. Moving, it is two curtains with their folds in
 * different places, drifting opposite ways while one brightens as the other dims, which reads as
 * light rippling along the curtain. Only whole views move, so it costs almost nothing to run.
 */
export function Lights(props: { moving: boolean }) {
  const tide = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!props.moving) { tide.setValue(0); return; }
    const running = Animated.loop(Animated.sequence([
      Animated.timing(tide, { toValue: 1, duration: 6500, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE }),
      Animated.timing(tide, { toValue: 0, duration: 6500, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE }),
    ]));
    running.start();
    return () => running.stop();
  }, [tide, props.moving]);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <Animated.View
        style={[styles.curtain, {
          opacity: tide.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }),
          transform: [{ translateX: tide.interpolate({ inputRange: [0, 1], outputRange: [-7, 7] }) }],
        }]}>
        <Curtain phase={0} />
      </Animated.View>
      {props.moving ? (
        <Animated.View
          style={[styles.curtain, {
            opacity: tide.interpolate({ inputRange: [0, 1], outputRange: [0.05, 0.95] }),
            transform: [
              { translateX: tide.interpolate({ inputRange: [0, 1], outputRange: [9, -9] }) },
              { scaleY: tide.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.06] }) },
            ],
          }]}>
          <Curtain phase={23} />
        </Animated.View>
      ) : null}
    </View>
  );
}

function TwinkleView(props: { star: Twinkler }) {
  const { star } = props;
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running = Animated.loop(Animated.sequence([
      Animated.delay(star.delayMs),
      Animated.timing(glow, { toValue: 1, duration: star.periodMs / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
      Animated.timing(glow, { toValue: 0, duration: star.periodMs / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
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
  const run = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const running = Animated.loop(Animated.sequence([
      Animated.delay(props.everyMs),
      Animated.timing(run, { toValue: 1, duration: 850, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }),
      Animated.timing(run, { toValue: 0, duration: 1, useNativeDriver: NATIVE }),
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

/**
 * The home screen's quiet sky. One soft wash of the sky's colour, strongest at the top, with a glow in one
 * corner; nothing is drawn behind the words. Fine snow falls down the whole page in both themes, over a few
 * stars at the edges at night. It stays put behind the page while the page scrolls over it. With the weather
 * switched off only the still wash is left.
 */
export function WeatherThrough() {
  const moving = useWeather();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const dark = themeName === 'dark';
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { top, ribbonA, ribbonB } = colors.sky;
  const ice = dark ? null : iceLook();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="weather-through"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`wash${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} stopOpacity={dark ? 0.9 : 0.75} />
            <Stop offset="0.4" stopColor={top} stopOpacity={dark ? 0.25 : 0.2} />
            <Stop offset="1" stopColor={top} stopOpacity={dark ? 0.12 : 0.3} />
          </LinearGradient>
          <RadialGradient id={`glow${id}`} cx="0.8" cy="0.06" rx="0.7" ry="0.24">
            <Stop offset="0" stopColor={ribbonA} stopOpacity={dark ? 0.26 : 0.85} />
            <Stop offset="1" stopColor={dark ? ribbonB : ribbonA} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#wash${id})`} />
        <Rect x="0" y="0" width="100" height="100" fill={`url(#glow${id})`} />
        {ice === 'b' ? (
          <>
            {/* MOCK: a glacier. A range of ice peaks along the top, lit from the right, and bergs in the bottom corners. */}
            {[[0, 9, 22, 7.5], [15, 30, 46, 3.5], [39, 51, 64, 8.5], [57, 73, 88, 2.5], [81, 93, 104, 7]].map(([from, tip, to, top], i) => (
              <G key={i}>
                <Polygon points={`${from},18 ${tip},${top} ${tip! + 4},18`} fill="#A9DCF4" />
                <Polygon points={`${tip},${top} ${to},18 ${tip! + 4},18`} fill="#FFFFFF" />
                <Polygon points={`${tip},${top} ${tip! + 2.2},${top! + 5} ${tip! - 2.5},${top! + 6.5}`} fill="#FFFFFF" opacity={0.9} />
                <Path d={`M${from} 18 L${tip} ${top} L${to} 18`} stroke="#58BDE8" strokeWidth={0.35} fill="none" opacity={0.8} />
              </G>
            ))}
            <Rect x="0" y="17.6" width="100" height="1.6" fill="#FFFFFF" opacity={0.85} />
            <Polygon points="0,100 0,86 8,80 15,87 22,84 31,100" fill="#FFFFFF" /><Polygon points="8,80 15,87 12,100 0,100 0,86" fill="#BFE6F8" opacity={0.8} />
            <Polygon points="100,100 100,84 91,78 84,88 78,85 68,100" fill="#FFFFFF" /><Polygon points="91,78 84,88 88,100 100,100 100,84" fill="#BFE6F8" opacity={0.8} />
          </>
        ) : null}
        {ice === 'w' || ice === 's' || ice === 'g' ? (
          <Path d="M0 100 L0 91 Q 14 86.5 30 90 T 62 89 T 100 87.5 L100 100 Z" fill="#FFFFFF" stroke="#A9C6D6" strokeWidth={0.3} />
        ) : null}
        {ice === 'c' ? (
          <>
            {/* MOCK: polar weather. A low sun with its halo, wind in the snow, a drift along the bottom. */}
            <Ellipse cx="80" cy="7" rx="7" ry="3.3" fill="#FFFFFF" />
            <Ellipse cx="80" cy="7" rx="24" ry="11" stroke="#8FD3EE" strokeWidth={0.5} fill="none" opacity={0.9} />
            <Ellipse cx="80" cy="7" rx="36" ry="16.6" stroke="#8FD3EE" strokeWidth={0.35} fill="none" opacity={0.55} />
            {[[4, 22], [38, 30], [62, 41], [10, 52], [48, 61], [70, 70], [20, 78], [55, 86]].map(([x, y], i) => (
              <Line key={i} x1={x} y1={y} x2={x! + 22} y2={y! + 1.6} stroke="#8FD3EE" strokeWidth={0.3} strokeLinecap="round" opacity={0.6} />
            ))}
            <Path d="M0 100 L0 93 Q 22 88 46 92.5 T 100 90 L100 100 Z" fill="#FFFFFF" stroke="#BFE6F8" strokeWidth={0.4} />
          </>
        ) : null}
      </Svg>
      {dark ? null : <IceCave />}
      {moving && dark ? <Stars width={size.width} count={11} rim shooting={false} /> : null}
      {moving && !dark && blizzardLook() ? <Blizzard /> : moving ? <Snow width={size.width} height={size.height} count={dark ? 24 : ice === 'c' ? 70 : ice === 'b' ? 52 : ice === 'a' ? 44 : ice === 'd' || ice === 'e' || ice === 'f' ? 46 : 30} layered /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Wider than the sky, so a curtain sliding sideways never shows its end.
  curtain: { position: 'absolute', left: -12, right: -12, top: 0, bottom: 0 },
});
