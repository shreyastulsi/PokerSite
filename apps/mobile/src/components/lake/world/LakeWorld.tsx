import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Image,
  PanResponder,
  PixelRatio,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { formatCents, type TableSummary } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { Snow } from '@/components/Weather';
import { stakeLabel } from '@/lib/lobby';
import { themeName } from '@/theme';
import { compose } from './projection';
import { renderer } from './renderer';

interface Props {
  showPrice: boolean;
  stakeRank: number;
  width: number;
  height: number;
  tables: TableSummary[];
  slots: Record<string, number>;
  capacity: number;
  active: boolean;
  animate: boolean;
  weather: boolean;
  chosen?: string;
  mine: string[];
  select: (t: TableSummary) => void;
  fallback: () => void;
  children?: ReactNode;
}
const night = themeName === 'dark';
const native = Platform.OS !== 'web';

const limit = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
type SeatLayout = { id: string; seats: number; occupied: number; angle: number };

// React can refresh the directory or receive a hand update many times without
// changing who is seated. Do not regenerate the mesh for those updates.
function surface() {
  let gl: ReturnType<typeof renderer> | undefined;
  let next: SeatLayout | undefined;
  let last = '';
  let fail: (() => void) | undefined;
  function draw() {
    if (!next || !gl) return;
    const { id, seats, occupied, angle } = next;
    const stamp = [id, seats, occupied, angle].join('/');
    if (stamp === last) return;
    try {
      gl.draw(id, seats, occupied, angle);
      last = stamp;
    } catch {
      fail?.();
    }
  }
  return {
    update(p: SeatLayout, fallback: () => void) {
      next = p;
      fail = fallback;
      draw();
    },
    init(ctx: ExpoWebGLRenderingContext) {
      try {
        gl = renderer(ctx, night);
        last = '';
        draw();
      } catch {
        fail?.();
      }
    },
    release() {
      gl?.dispose();
      gl = undefined;
      last = '';
    },
  };
}

// Expo can throw during canvas creation before onContextCreate is reached
// (for example, when WebGL is disabled in the browser).
class CanvasBoundary extends Component<{ fallback: () => void; children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.fallback();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function TableModel(props: SeatLayout & { width: number; fallback: () => void }) {
  // Render up to phone Retina resolution, but bound the multisample
  // color/depth buffers when the window is tablet-sized.
  const ratio = Math.min(1, 3 / PixelRatio.get(), 1240 / (props.width * PixelRatio.get()));
  const [layer] = useState(surface);
  useLayoutEffect(() => {
    layer.update(props, props.fallback);
  });
  useEffect(() => layer.release, [layer]);
  return (
    <CanvasBoundary fallback={props.fallback}>
      <GLView
        pointerEvents="none"
        style={{
          width: props.width * ratio,
          height: props.width * 0.72 * ratio,
          transform: [{ scale: 1 / ratio }],
        }}
        msaaSamples={4}
        onContextCreate={layer.init}
      />
    </CanvasBoundary>
  );
}

function movement(animate: boolean) {
  const travel = new Animated.Value(animate ? -0.85 : 0);
  const approach = new Animated.Value(0);
  const pan = new Animated.Value(0);
  const gestures = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderGrant: () => travel.stopAnimation(),
    onPanResponderMove: (_, g) => travel.setValue(limit(-g.dy / 220, -1, 1)),
    onPanResponderRelease: () => settle(),
    onPanResponderTerminate: () => settle(),
  });
  function settle() {
    Animated.timing(travel, {
      toValue: 0,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: native,
    }).start();
  }
  return { travel, approach, pan, gestures };
}

type Anchor = ReturnType<typeof compose>[number];
function Destination({
  view,
  table,
  anchor,
  rig,
  labelWidth,
}: {
  view: Props;
  table: TableSummary;
  anchor: Anchor;
  rig: ReturnType<typeof movement>;
  labelWidth: number;
}) {
  const { width, height, chosen } = view;
  const { travel, approach } = rig;
  const { x, y, size, depth } = anchor;
  const focused = chosen === table.id;
  const [zoom] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const move = Animated.timing(zoom, {
      toValue: Number(focused),
      duration: view.animate ? 360 : 0,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: native,
    });
    move.start();
    return () => move.stop();
  }, [zoom, focused, view.animate]);
  const closeSize = Math.min(width * 0.96, height * 0.67);
  const closeY = height * 0.25;
  const drawn = Animated.add(
    zoom.interpolate({ inputRange: [0, 1], outputRange: [size / width, closeSize / width] }),
    Animated.multiply(travel, depth * 0.063),
  );
  const moveX = zoom.interpolate({ inputRange: [0, 1], outputRange: [x - width / 2, 0] });
  const moveY = Animated.add(
    zoom.interpolate({ inputRange: [0, 1], outputRange: [y, closeY] }),
    Animated.multiply(travel, height * 0.094 * depth),
  );
  const opacity = Animated.add(Animated.subtract(1, approach), zoom).interpolate({
    inputRange: [0, 0.7, 1],
    outputRange: [0, 0.87, 1],
    extrapolate: 'clamp',
  });
  const c = table.config;
  const open = c.seats - table.seated;
  const seats = view.mine.includes(table.id) ? 'Your seat' : open ? open + ' open' : 'Full';
  const price = formatCents(c.minBuyIn) + '–' + formatCents(c.maxBuyIn);
  const go = () => router.push(`/table/${table.id}`);
  const hitWidth = Math.max(labelWidth, size);
  const inset = (hitWidth - labelWidth) / 2;
  const labelX = limit(x, hitWidth / 2 + 5, width - hitWidth / 2 - 5);
  const labelY = Animated.add(moveY, Animated.multiply(drawn, width * 0.335));
  const hitHeight = size * 0.59;
  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          width,
          height: width * 0.72,
          alignItems: 'center',
          justifyContent: 'center',
          top: -width * 0.36,
          opacity,
          transform: [{ translateX: moveX }, { translateY: moveY }, { scale: drawn }],
        }}
      >
        <TableModel
          key={width}
          id={table.id}
          seats={c.seats}
          occupied={table.seated}
          angle={anchor.angle}
          width={width}
          fallback={view.fallback}
        />
      </Animated.View>
      <Animated.View
        pointerEvents={chosen ? 'none' : 'box-none'}
        accessibilityElementsHidden={!!chosen}
        importantForAccessibility={chosen ? 'no-hide-descendants' : 'auto'}
        style={{
          position: 'absolute',
          width: hitWidth,
          left: labelX - hitWidth / 2,
          top: -hitHeight,
          opacity: approach.interpolate({ inputRange: [0, 0.42, 1], outputRange: [1, 0, 0] }),
          transform: [{ translateY: labelY }],
        }}
      >
        <Pressable
          testID={'lake-game-' + table.id}
          accessibilityRole="button"
          accessibilityLabel={`Open ${c.name}, ${c.game}, ${stakeLabel(c)}, buy-in ${price}, ${seats}`}
          onPress={go}
          style={{ paddingTop: hitHeight, paddingHorizontal: inset }}
        >
          <View style={styles.nameplate}>
            <View style={{ flex: 1, paddingLeft: 10, paddingVertical: 6, paddingRight: 43 }}>
              <Text numberOfLines={1} style={styles.title}>
                {c.name}
              </Text>
              <Text numberOfLines={1} style={styles.meta}>
                {view.showPrice ? stakeLabel(c) : c.game} · {seats}
              </Text>
            </View>
          </View>
        </Pressable>
        <Pressable
          testID={'lake-preview-' + table.id}
          onPress={() => view.select(table)}
          accessibilityRole="button"
          accessibilityLabel={'Live preview of ' + c.name}
          style={[styles.eye, { right: inset }]}
        >
          <Icon name="eye" size={19} color={night ? '#B9F7EF' : '#075755'} />
        </Pressable>
      </Animated.View>
    </>
  );
}

export function LakeWorld(props: Props) {
  const { width, height, tables, slots, chosen, animate } = props;
  const [rig] = useState(() => movement(animate));
  const { travel, approach, pan } = rig;
  const previousRank = useRef(props.stakeRank);
  useLayoutEffect(() => {
    const direction = Math.sign(props.stakeRank - previousRank.current);
    previousRank.current = props.stakeRank;
    pan.setValue(0);
    if (!animate || !direction || chosen) return;
    pan.setValue(direction);
    const slide = Animated.timing(pan, {
      toValue: 0,
      duration: 270,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: native,
    });
    slide.start();
    return () => slide.stop();
  }, [pan, props.stakeRank, animate, chosen]);
  useEffect(() => {
    const entry = Animated.timing(travel, {
      toValue: 0,
      duration: animate ? 700 : 0,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: native,
    });
    entry.start();
    return () => entry.stop();
  }, [travel, animate]);
  useEffect(() => {
    const slide = Animated.timing(approach, {
      toValue: Number(!!chosen),
      duration: animate ? 360 : 0,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: native,
    });
    slide.start();
    return () => slide.stop();
  }, [approach, chosen, animate]);
  const count = Math.max(props.capacity, ...Object.values(slots).map((n) => n + 1));
  const positions = compose(width, height, count);
  const labelWidth = Math.min(count === 4 ? width * 0.44 : width * 0.54, 218);
  return (
    <View
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      testID="lake-world"
      {...(chosen || !animate ? {} : rig.gestures.panHandlers)}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            transform: [
              { translateX: Animated.multiply(pan, width * 0.018) },
              { translateY: Animated.multiply(travel, height * 0.018) },
              {
                scale: Animated.add(
                  1.055,
                  Animated.add(Animated.multiply(travel, 0.042), Animated.multiply(approach, 0.24)),
                ),
              },
            ],
          },
        ]}
      >
        <Image
          resizeMode="stretch"
          source={
            night
              ? require('../../../../assets/images/cove-night.webp')
              : require('../../../../assets/images/cove-day.webp')
          }
          style={{ position: 'absolute', width: '100%', height: '121%', top: '-5%' }}
        />
      </Animated.View>
      <Animated.View
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, { transform: [{ translateX: Animated.multiply(pan, width * 0.13) }] }]}
      >
        {tables.map((table) => (
          <Destination
            key={table.id}
            view={props}
            rig={rig}
            anchor={positions[slots[table.id]]}
            table={table}
            labelWidth={labelWidth}
          />
        ))}
      </Animated.View>
      {props.weather && !night && animate && props.active && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Snow width={width} height={height} count={19} layered />
        </View>
      )}
      {chosen && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: approach.interpolate({
                inputRange: [0, 0.58, 1],
                outputRange: [0, 0, 1],
              }),
            },
          ]}
        >
          {props.children}
        </Animated.View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  nameplate: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: night ? 'rgba(5,32,40,.93)' : 'rgba(245,255,253,.95)',
    borderWidth: 0.7,
    borderColor: night ? '#669698' : '#FFFFFF',
    boxShadow: '0 4px 12px rgba(0,20,29,.32)',
  },
  title: { fontSize: 13, fontWeight: '700', color: night ? '#FFF9E9' : '#062E38' },
  meta: { fontSize: 11, marginTop: 1, fontWeight: '500', color: night ? '#B3DBD9' : '#28565A' },
  eye: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
