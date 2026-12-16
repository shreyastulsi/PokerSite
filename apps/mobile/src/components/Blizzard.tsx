import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { blizzardLook } from '@/iceLooks';

/**
 * MOCKS ONLY, not for merging. A blizzard: snow driven across the screen by wind, in three depths that
 * move at different speeds. Each depth is one sheet of streaks, tiled, sliding along the wind; the sheet
 * moves by a whole number of tiles per loop, so the loop has no seam.
 */
function rand(i: number, salt: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function Sheet(props: { width: number; height: number; count: number; thick: number; long: number; opacity: number; ms: number; color: string; salt: number }) {
  const { width, height } = props;
  const slide = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(slide, { toValue: 1, duration: props.ms, easing: Easing.linear, useNativeDriver: false }));
    loop.start();
    return () => loop.stop();
  }, [slide, props.ms]);
  // The wind: two screens across for every screen down.
  const angle = `${(Math.atan2(height, 2 * width) * 180) / Math.PI}deg`;
  const streaks = useMemo(() => {
    const out: { x: number; y: number; scale: number; fade: number }[] = [];
    for (let i = 0; i < props.count; i += 1) out.push({ x: rand(i, props.salt), y: rand(i, props.salt + 1), scale: 0.6 + rand(i, props.salt + 2) * 0.8, fade: 0.55 + rand(i, props.salt + 3) * 0.45 });
    return out;
  }, [props.count, props.salt]);
  const tiles = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]] as const;
  return (
    <Animated.View style={{
      position: 'absolute', left: 0, top: 0, width: width * 3, height: height * 2, opacity: props.opacity,
      transform: [
        { translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-2 * width, 0] }) },
        { translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [-height, 0] }) },
      ],
    }}>
      {tiles.map(([tx, ty]) => streaks.map((s, i) => (
        <View key={`${tx}-${ty}-${i}`} style={{
          position: 'absolute', left: (tx + s.x) * width, top: (ty + s.y) * height, width: props.long * s.scale, height: props.thick * s.scale,
          borderRadius: props.thick, backgroundColor: props.color, opacity: s.fade, transform: [{ rotate: angle }],
        }} />
      )))}
    </Animated.View>
  );
}

/**
 * The storm over an area. `front` is the thin part that passes in front of the page (a few near streaks);
 * without it, the whole storm, for behind the page. In the gusts look the storm swells and eases.
 */
export function Blizzard(props: { front?: boolean }) {
  const look = blizzardLook();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const gust = useRef(new Animated.Value(look === 'g' ? 0 : 1)).current;
  useEffect(() => {
    if (look !== 'g') return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(gust, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: false }),
      Animated.delay(1600),
      Animated.timing(gust, { toValue: 0, duration: 2200, easing: Easing.in(Easing.quad), useNativeDriver: false }),
      Animated.delay(900),
    ]));
    loop.start();
    return () => loop.stop();
  }, [gust, look]);
  if (!look) return null;
  // On a white page snow has to be drawn as its shadow; against a storm sky it is white.
  const snow = look === 'w' ? '#9DBBCC' : '#FFFFFF';
  const { width, height } = size;
  return (
    <Animated.View pointerEvents="none" testID={props.front ? 'blizzard-front' : 'blizzard'}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden', opacity: look === 'g' ? gust.interpolate({ inputRange: [0, 1], outputRange: [0.18, 1] }) : 1 }]}
      onLayout={(e) => setSize({ width: Math.round(e.nativeEvent.layout.width), height: Math.round(e.nativeEvent.layout.height) })}>
      {width > 0 && height > 0 ? (
        props.front ? (
          <>
            <Sheet width={width} height={height} count={7} thick={3.2} long={26} opacity={0.75} ms={1500} color={snow} salt={41} />
            <Sheet width={width} height={height} count={16} thick={2} long={12} opacity={0.6} ms={2300} color={snow} salt={53} />
          </>
        ) : (
          <>
            <Sheet width={width} height={height} count={90} thick={1.4} long={6} opacity={0.75} ms={6200} color={snow} salt={3} />
            <Sheet width={width} height={height} count={56} thick={2} long={13} opacity={0.85} ms={3600} color={snow} salt={17} />
            <Sheet width={width} height={height} count={22} thick={3} long={26} opacity={0.9} ms={2100} color={snow} salt={29} />
          </>
        )
      ) : null}
    </Animated.View>
  );
}

/** Snow that has settled along the top edge of whatever it is placed in. */
export function SnowCap(props: { deep?: boolean }) {
  if (!blizzardLook()) return null;
  const h = props.deep ? 20 : 14;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -2, right: -2, top: -h * 0.55, height: h }}>
      <Svg width="100%" height="100%" viewBox="0 0 100 14" preserveAspectRatio="none">
        <Path d="M0 9 Q 4 3 11 5.5 T 26 4 T 43 6.5 T 61 3.5 T 79 6 T 100 4.5 L100 11.5 Q 75 14 50 12 T 0 12 Z" fill="#FFFFFF" stroke="#A9C6D6" strokeWidth={0.5} />
      </Svg>
    </View>
  );
}
