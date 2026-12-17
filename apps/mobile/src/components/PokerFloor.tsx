import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import type { TableSummary } from '@poker/protocol';
import { FloorHand } from '@/components/FloorHand';
import { useLiveTable } from '@/lib/liveTable';
import { spectator } from '@/lib/lake';
import { useRunOut } from '@/lib/runOut';
import { useStore } from '@/lib/store';
import { Icon } from '@/components/Icons';
import { Txt } from '@/components/ui';
import { Snow } from '@/components/Weather';
import { useWeather } from '@/lib/weather';
import { buyIn, planFloor, shoreline, nearViewport, type FloorGroup } from '@/lib/floor';
import { alpha } from '@/lib/colorMix';
import { colors, themeName } from '@/theme';

// Pre-rendered 3D models include the rail, feet, chairs, chip stacks,
// lanterns, shadows and an alpha reflection. No GL contexts per game.
const models = {
  fern: {
    2: require('../../assets/images/floor/fern2.webp'),
    6: require('../../assets/images/floor/fern6.webp'),
    9: require('../../assets/images/floor/fern9.webp'),
  },
  lagoon: {
    2: require('../../assets/images/floor/lagoon2.webp'),
    6: require('../../assets/images/floor/lagoon6.webp'),
    9: require('../../assets/images/floor/lagoon9.webp'),
  },
  tide: {
    2: require('../../assets/images/floor/tide2.webp'),
    6: require('../../assets/images/floor/tide6.webp'),
    9: require('../../assets/images/floor/tide9.webp'),
  },
  plum: {
    2: require('../../assets/images/floor/plum2.webp'),
    6: require('../../assets/images/floor/plum6.webp'),
    9: require('../../assets/images/floor/plum9.webp'),
  },
  wine: {
    2: require('../../assets/images/floor/wine2.webp'),
    6: require('../../assets/images/floor/wine6.webp'),
    9: require('../../assets/images/floor/wine9.webp'),
  },
};
const night = themeName === 'dark';
const panorama = night
  ? require('../../assets/images/floor/night.webp')
  : require('../../assets/images/floor/day.webp');
function model(t: TableSummary) {
  const { bigBlind, game, seats } = t.config;
  const style =
    bigBlind >= 1000
      ? 'wine'
      : game === 'PLO4'
        ? 'plum'
        : bigBlind >= 100
          ? 'tide'
          : bigBlind >= 20
            ? 'lagoon'
            : 'fern';
  return models[style][seats === 2 || seats === 9 ? seats : 6];
}

export type FloorActions = {
  groups: FloorGroup[];
  mine: Set<string>;
  jump?: { key: string };
  animate: boolean;
  open: (t: TableSummary) => void;
  preview: (t: TableSummary) => void;
};

function FloorTable({
  t,
  art,
  active,
  group,
  open,
  preview,
  mine,
}: Pick<FloorActions, 'open' | 'preview'> & {
  t: TableSummary;
  art: number;
  active: boolean;
  group: FloorGroup;
  mine: boolean;
}) {
  const c = t.config;
  const raw = useLiveTable(t.id, active);
  const timing = useStore((s) => s.config?.runOut);
  const view = useRunOut(raw?.status === 'open' ? raw : undefined, timing);
  const data = view ? spectator(view) : null;
  const free = data ? data.seats.filter((s) => s.status === 'empty').length : c.seats - t.seated;
  const seats = mine ? 'Your seat' : free ? free + ' open' : 'Full';
  return (
    <View style={{ width: '100%' }}>
      <Pressable
        testID={'table-card-' + t.id}
        accessibilityRole="button"
        accessibilityLabel={`Open ${c.name}, ${t.groupName}, ${group.title}, ${c.game}, ${c.seats} seats, ${seats}, buy-in ${buyIn(t)}`}
        style={({ pressed }) => ({ alignItems: 'center', opacity: pressed ? 0.7 : 1 })}
        onPress={() => open(t)}
      >
        <View style={{ width: art, height: art * 0.68 }}>
          <Image source={model(t)} contentFit="contain" style={StyleSheet.absoluteFill} />
          {data && <FloorHand data={data} width={art} count={c.seats} omaha={c.game === 'PLO4'} />}
        </View>
        <View style={styles.tag}>
          <Txt numberOfLines={2} style={styles.name}>
            {c.name}
          </Txt>
          <Txt numberOfLines={1} variant="tiny" style={styles.sub}>
            {c.game} · {seats}
          </Txt>
          {!group.range && (
            <Txt variant="tiny" numberOfLines={1} style={styles.sub}>
              {buyIn(t)} buy-in
            </Txt>
          )}
        </View>
      </Pressable>
      <Pressable
        testID={'preview-' + t.id}
        accessibilityRole="button"
        accessibilityLabel={'Preview ' + c.name}
        onPress={() => preview(t)}
        style={styles.eye}
      >
        <Icon name="eye" color={night ? '#9CF0E5' : '#096069'} size={18} />
      </Pressable>
    </View>
  );
}

export function PokerFloor(props: FloorActions & { active: boolean }) {
  const { groups, jump, animate } = props;
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => subscription.remove();
  }, []);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width, height } = size;
  const { fontScale } = useWindowDimensions();
  const weather = useWeather();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [offset] = useState(() => new Animated.Value(0));
  const plan = useMemo(
    () => planFloor(groups, width, height, Math.max(1, fontScale)),
    [groups, width, height, fontScale],
  );
  const { column, zones, total, band, horizon, padding } = plan;
  const { stops, offsets, imageWidth } = shoreline(zones, width, height);
  const distance = Math.max(0, total - width);
  const translateX =
    stops.length > 1
      ? offset.interpolate({ inputRange: stops, outputRange: offsets, extrapolate: 'clamp' })
      : (offsets[0] ?? 0);
  // Quantize viewport tracking so React only updates once per half-column.
  // The scene and flag translations stay on the native animation driver.
  const [viewport, setViewport] = useState(0);
  useEffect(() => {
    const token = offset.addListener(({ value }) => {
      setViewport((Math.round((value * 2) / column) * column) / 2);
    });
    return () => offset.removeListener(token);
  }, [offset, column]);
  const lastJump = useRef<typeof jump>(undefined);
  const keys = groups.map((g) => g.key).join(',');
  const lastKeys = useRef(keys);
  useEffect(() => {
    if (!width || !height) return;
    const changed = lastJump.current !== jump;
    if (changed || lastKeys.current !== keys) {
      const zone = changed && jump ? zones.find((z) => z.group.key === jump.key) : undefined;
      const x = zone ? zone.x - Math.max(0, (width - zone.span) / 2) : 0;
      scroll.current?.scrollTo({ x: Math.max(0, Math.min(distance, x)), animated: !!zone && animate });
      lastJump.current = jump;
      lastKeys.current = keys;
    }
  }, [jump, keys, width, height, zones, distance, animate]);

  useEffect(() => {
    if (Platform.OS !== 'web' || distance <= 0) return;
    const node = scroll.current?.getScrollableNode() as HTMLElement | undefined;
    if (!node) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      event.preventDefault();
      node.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1);
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [distance, width]);
  return (
    <View style={styles.frame} onLayout={(e) => setSize(e.nativeEvent.layout)} testID="poker-floor">
      {width > 0 && height > 0 && (
        <>
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              top: -height * 0.052,
              width: imageWidth,
              height: height * 1.052,
              transform: [{ translateX }],
            }}
          >
            <Image source={panorama} contentFit="fill" style={StyleSheet.absoluteFill} />
          </Animated.View>
          {weather && animate && !night && (
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <Snow width={width} height={height} layered count={17} />
            </View>
          )}
          <Animated.ScrollView
            horizontal
            ref={scroll}
            testID="floor-pan"
            bounces={false}
            showsHorizontalScrollIndicator={false}
            onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: offset } } }], {
              useNativeDriver: Platform.OS !== 'web',
            })}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: padding, paddingTop: horizon }}
          >
            {zones.map(({ group, span, points, x }, i) => {
              // Follow the viewport center only while it is inside this stake.
              const start = x + padding + (column - width) / 2;
              const limit = span - column;
              const follow = offset.interpolate({
                inputRange: [start, start + limit],
                outputRange: [0, limit],
                extrapolate: 'clamp',
              });
              return (
                <View key={group.key} style={{ width: span }} testID={'zone-' + group.key}>
                  <Animated.View
                    style={{
                      height: band,
                      width: column,
                      justifyContent: 'center',
                      transform: [{ translateX: follow }],
                    }}
                  >
                    <View style={styles.flag}>
                      <Txt style={styles.stakes}>{group.title}</Txt>
                      <Txt variant="tiny" style={styles.detail}>
                        {group.range ? group.range + ' buy-in' : group.games.length + ' games'}
                      </Txt>
                    </View>
                  </Animated.View>
                  {i > 0 && <View style={styles.divider} />}
                  {points.map(({ t, art, left, top }) => {
                    const visible = nearViewport(x + padding + left, column, viewport, width);
                    return (
                      <View
                        key={t.id}
                        style={{ position: 'absolute', width: column - 8, left: left + 4, top: band + top }}
                      >
                        <FloorTable
                          t={t}
                          art={art}
                          active={props.active && foreground && visible}
                          group={group}
                          open={props.open}
                          preview={props.preview}
                          mine={props.mine.has(t.id)}
                        />
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </Animated.ScrollView>
          {distance > 0 && (
            <View style={styles.track} pointerEvents="none">
              <Animated.View
                style={[
                  styles.thumb,
                  {
                    width: (width * width) / total,
                    transform: [{ translateX: Animated.multiply(offset, width / total) }],
                  },
                ]}
              />
            </View>
          )}
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  frame: { flex: 1, overflow: 'hidden', backgroundColor: night ? '#0B3044' : '#9DD8EB' },
  divider: {
    position: 'absolute',
    top: 6,
    bottom: 8,
    left: 0,
    width: 1,
    backgroundColor: 'rgba(255,255,255,.46)',
  },
  flag: {
    alignSelf: 'center',
    paddingHorizontal: 17,
    paddingVertical: 6,
    gap: 1,
    borderRadius: 16,
    alignItems: 'center',
    backgroundColor: 'rgba(4,35,49,.9)',
    borderWidth: 1,
    borderColor: '#FFFFFF68',
  },
  stakes: { color: '#FFF8DC', fontWeight: '800', fontSize: 14, fontVariant: ['tabular-nums'] },
  detail: { color: '#E1F8FC', flexShrink: 1 },
  tag: {
    width: '100%',
    paddingLeft: 10,
    paddingRight: 36,
    paddingVertical: 6,
    justifyContent: 'center',
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: night ? '#66ACA8' : '#FFFFFF',
    backgroundColor: night ? 'rgba(6,32,43,.95)' : 'rgba(245,254,255,.96)',
    boxShadow: '0px 3px 10px rgba(5,30,45,.17)',
  },
  name: { fontSize: 12, fontWeight: '800', color: night ? '#FEF8EA' : '#082E3A' },
  sub: { marginTop: 1, color: night ? '#B6DDE1' : '#365A68' },
  eye: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    height: 44,
    width: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  track: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: alpha(colors.bg, 0.36),
  },
  thumb: { height: 4, borderRadius: 3, backgroundColor: night ? '#8FF5DB' : '#105B7D' },
});
