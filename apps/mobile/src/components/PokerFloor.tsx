import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  Text,
  useWindowDimensions,
  type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import type { TableSummary } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { Txt } from '@/components/ui';
import { Crossing, FloorSurface, RidgeMark } from './FloorSurface';
import { availability, buyIn, gameName, floorPages, floorDimensions, type FloorGroup } from '@/lib/floor';
import { themeName } from '@/theme';
import { Snow } from '@/components/Weather';
import { useWeather } from '@/lib/weather';

import { furniture } from './floorModels';
const night = themeName === 'dark';
function model(t: TableSummary, far: boolean) {
  const models = furniture[night ? 'night' : 'day'][far ? 'far' : 'near'];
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
  far,
  compact,
  tiny,
  group,
  open,
  preview,
  mine,
}: Pick<FloorActions, 'open' | 'preview'> & {
  t: TableSummary;
  art: number;
  far: boolean;
  compact: boolean;
  tiny: boolean;
  group: FloorGroup;
  mine: boolean;
}) {
  const c = t.config;
  const seats = mine ? 'Your seat' : availability(t);
  const full = t.seated >= c.seats && !mine;
  return (
    <View style={{ width: '100%' }}>
      <Pressable
        testID={'table-card-' + t.id}
        accessibilityRole="button"
        accessibilityLabel={`Open ${c.name}, ${t.groupName}, ${group.title}, ${gameName(t)}, ${seats}, buy-in ${buyIn(t)}`}
        style={({ pressed }) => ({ alignItems: 'center', opacity: pressed ? 0.7 : 1 })}
        onPress={() => open(t)}
      >
        {art > 24 && (
          <Image
            source={model(t, far)}
            contentFit="contain"
            style={{ width: art, height: art * 0.68, opacity: far ? 0.95 : 1 }}
          />
        )}
        <View style={[styles.tag, compact && { paddingVertical: 4, paddingLeft: 7, paddingRight: 30 }]}>
          <Txt numberOfLines={compact ? 1 : 2} style={styles.name}>
            {c.name}
          </Txt>
          {!tiny && (
            <Txt numberOfLines={1} variant="tiny" style={styles.sub}>
              {gameName(t)}
            </Txt>
          )}
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.86}
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            style={[styles.available, compact && { fontSize: 11 }, full && styles.full]}
          >
            {seats}
          </Text>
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

type PanelProps = FloorActions & {
  width: number;
  height: number;
  group: FloorGroup;
  index: number;
  go: (index: number) => void;
  choose: () => void;
};
type ScrollHandle = React.ComponentRef<typeof ScrollView>;
const webSnap =
  Platform.OS === 'web' ? ({ scrollSnapAlign: 'start', scrollSnapStop: 'always' } as ViewStyle) : undefined;
const tint = night ? '#D1F7FF' : '#0A4159';

function Step({
  name,
  disabled,
  onPress,
  vertical,
  back,
}: {
  name: string;
  disabled: boolean;
  onPress: () => void;
  vertical?: boolean;
  back?: boolean;
}) {
  return (
    <Pressable
      testID={name}
      accessibilityRole="button"
      accessibilityLabel={name}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.step,
        vertical && styles.vertical,
        { opacity: disabled ? 0.48 : pressed ? 0.55 : 1 },
      ]}
      onPress={onPress}
    >
      <View style={{ transform: [{ rotate: vertical ? (back ? '90deg' : '-90deg') : back ? '180deg' : '0deg' }] }}>
        <Icon name="go" color={tint} size={18} />
      </View>
      {vertical && (
        <Text style={styles.direction} maxFontSizeMultiplier={1.25}>
          {back ? 'Lower' : 'Higher'}
        </Text>
      )}
    </Pressable>
  );
}

function Stake(props: PanelProps) {
  const { group, width, height, go, index, groups, animate } = props;
  const pages = floorPages(group);
  const scroll = useRef<ScrollHandle>(null);
  const [current, setCurrent] = useState(0);
  const pageIndex = Math.min(current, pages.length - 1);
  const page = pages[pageIndex];
  const multiple = pages.length > 1;
  const { fontScale } = useWindowDimensions();
  const layout = floorDimensions(width, height, page.games.length, fontScale, multiple);
  const lastWidth = useRef(width);
  useEffect(() => {
    if (lastWidth.current !== width || current !== pageIndex) {
      scroll.current?.scrollTo({ x: pageIndex * width, animated: false });
      lastWidth.current = width;
      setCurrent(pageIndex);
    }
  }, [width, current, pageIndex]);
  const turn = (delta: number) => scroll.current?.scrollTo({ x: width * (pageIndex + delta), animated: animate });
  const { compact, space, controls } = layout;
  return (
    <View style={[{ width, height }, webSnap]} testID={'stake-' + group.key}>
      <FloorSurface blind={group.blinds.bigBlind} width={width} height={height} />
      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        directionalLockEnabled
        nestedScrollEnabled
        bounces={false}
        testID={'games-' + group.key}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ height: space, flexGrow: 0 }}
        scrollEventThrottle={32}
        onScroll={(event) =>
          setCurrent(
            Math.max(0, Math.min(pages.length - 1, Math.round(event.nativeEvent.contentOffset.x / width))),
          )
        }
      >
        {pages.map((p, i) => {
          const { art, column, row, farArt, topInset } = floorDimensions(
            width,
            height,
            p.games.length,
            fontScale,
            multiple,
          );
          const tiny = art < 64;
          return (
            <View
              key={p.key}
              testID={'games-page-' + group.key + '-' + i}
              accessibilityElementsHidden={i !== pageIndex}
              importantForAccessibility={i === pageIndex ? 'auto' : 'no-hide-descendants'}
              style={[{ width, height: space, alignItems: 'center', justifyContent: 'center' }, webSnap]}
            >
              {[p.games.slice(0, 2), p.games.slice(2)].map(
                (games, r) =>
                  games.length > 0 && (
                    <View
                      key={r}
                      style={{
                        height: row,
                        paddingTop: r === 0 && p.games.length > 2 ? topInset : 0,
                        flexDirection: 'row',
                        gap: 10,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {games.map((t) => (
                        <View key={t.id} style={{ width: column }}>
                          <FloorTable
                            t={t}
                            group={group}
                            art={r === 0 && p.games.length > 2 ? farArt : art}
                            far={r === 0 && p.games.length > 2}
                            compact={compact}
                            tiny={tiny}
                            mine={props.mine.has(t.id)}
                            open={props.open}
                            preview={props.preview}
                          />
                        </View>
                      ))}
                    </View>
                  ),
              )}
            </View>
          );
        })}
      </ScrollView>
      <View
        style={{
          height: controls,
          alignItems: 'center',
          justifyContent: 'center',
          paddingBottom: compact ? 4 : 10,
        }}
      >
        {multiple && (
          <View style={styles.pager}>
            <Step back name="Previous page" disabled={pageIndex === 0} onPress={() => turn(-1)} />
            <Text style={styles.pageNumber} maxFontSizeMultiplier={1.2}>
              Page {pageIndex + 1} of {pages.length}
            </Text>
            <Step name="Next page" disabled={pageIndex === pages.length - 1} onPress={() => turn(1)} />
          </View>
        )}
        <View style={styles.rail}>
          <Step vertical back name="Lower stakes" disabled={!index} onPress={() => go(index - 1)} />
          <Pressable
            accessibilityRole="button"
            testID={'plaque-' + group.key}
            accessibilityLabel={group.title + ', ' + page.range + ' buy-in. Choose stakes'}
            onPress={props.choose}
            style={({ pressed }) => [styles.plaque, { opacity: pressed ? 0.75 : 1 }]}
          >
            <View style={styles.inlay}>
              {!compact && <RidgeMark />}
              <Text adjustsFontSizeToFit numberOfLines={1} maxFontSizeMultiplier={1.13} style={styles.stakes}>
                {group.title}
              </Text>
              <Text adjustsFontSizeToFit numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.detail}>
                {page.range} buy-in
              </Text>
            </View>
          </Pressable>
          <Step
            vertical
            name="Higher stakes"
            disabled={index === groups.length - 1}
            onPress={() => go(index + 1)}
          />
        </View>
      </View>
    </View>
  );
}

export function PokerFloor(props: FloorActions & { choose: () => void }) {
  const { groups, jump, animate } = props;
  const weather = useWeather();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width, height } = size;
  const scroll = useRef<ScrollHandle>(null);
  const [offset] = useState(() => new Animated.Value(0));
  const active = useRef(groups[0]?.key);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!height) return;
    const token = offset.addListener(({ value }) => {
      const next = Math.min(groups.length - 1, Math.max(0, Math.round(value / height)));
      active.current = groups[next].key;
      setIndex(next);
    });
    return () => offset.removeListener(token);
  }, [offset, height, groups]);
  const keys = groups.map((g) => g.key).join(',');
  const go = useCallback(
    (to: number, animated = animate) => {
      scroll.current?.scrollTo({ y: Math.max(0, to) * height, animated });
    },
    [height, animate],
  );
  const lastJump = useRef<typeof jump>(undefined);
  const geometry = keys + '@' + height;
  const lastGeometry = useRef('');
  useEffect(() => {
    if (!width || !height) return;
    const selected = jump && jump !== lastJump.current;
    if (!selected && geometry === lastGeometry.current) return;
    const target = selected ? jump.key : active.current;
    const to = Math.max(
      0,
      groups.findIndex((g) => g.key === target),
    );
    lastGeometry.current = geometry;
    lastJump.current = jump;
    active.current = groups[to].key;
    setIndex(to);
    go(to, !!selected && animate);
  }, [jump, geometry, width, height, groups, animate, go]);
  return (
    <View onLayout={(e) => setSize(e.nativeEvent.layout)} style={styles.frame} testID="poker-floor">
      {width > 0 && height > 0 && (
        <Animated.ScrollView
          ref={scroll}
          testID="floor-pan"
          pagingEnabled
          nestedScrollEnabled
          directionalLockEnabled
          bounces={false}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], {
            useNativeDriver: Platform.OS !== 'web',
          })}
        >
          {groups.map((group, i) => (
            <View
              key={group.key}
              style={[{ width, height }, webSnap]}
              accessibilityElementsHidden={index !== i}
              importantForAccessibility={index === i ? 'auto' : 'no-hide-descendants'}
            >
              <Stake {...props} group={group} index={i} width={width} height={height} go={go} />
            </View>
          ))}
          {animate &&
            groups.slice(1).map((g, i) => {
              const start = i * height;
              const fade = offset.interpolate({
                inputRange: [start, start + height * 0.35, start + height * 0.65, start + height],
                outputRange: [0, 1, 1, 0],
                extrapolate: 'clamp',
              });
              return (
                <Animated.View
                  key={'pass-' + g.key}
                  pointerEvents="none"
                  style={{ position: 'absolute', top: start + height - 72, width, height: 144, opacity: fade }}
                >
                  <Crossing />
                </Animated.View>
              );
            })}
        </Animated.ScrollView>
      )}
      {weather && animate && !night && height > 0 && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Snow width={width} height={height} layered count={14} />
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  frame: { flex: 1, overflow: 'hidden', backgroundColor: night ? '#111E46' : '#DAF1FA' },
  tag: {
    width: '100%',
    paddingLeft: 10,
    paddingRight: 35,
    paddingVertical: 7,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: night ? '#ADDEF039' : '#FFFFFFBA',
    backgroundColor: night ? '#051A27E3' : '#F4FCFFF0',
  },
  name: { fontSize: 13, fontWeight: '800', color: night ? '#F8FBFF' : '#082E3A' },
  sub: { marginTop: 1, color: night ? '#B6DDE1' : '#365A68' },
  available: { marginTop: 3, fontWeight: '800', fontSize: 12, color: night ? '#81F3D7' : '#00604E' },
  full: { color: night ? '#B6DDE1' : '#365A68' },
  eye: {
    position: 'absolute',
    right: 0,
    bottom: 7,
    height: 44,
    width: 34,
    justifyContent: 'center',
    alignItems: 'center',
  },
  vertical: {
    backgroundColor: night ? '#061F32C9' : '#EBFAFFD9',
    paddingVertical: 7,
    borderRadius: 14,
    minWidth: 61,
  },
  pager: {
    backgroundColor: night ? '#061F32D6' : '#EBFAFFF5',
    borderRadius: 18,
    flexDirection: 'row',
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
    marginBottom: 3,
  },
  pageNumber: { fontSize: 12, fontWeight: '700', color: tint, fontVariant: ['tabular-nums'] },
  rail: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    maxWidth: 430,
    paddingHorizontal: 12,
  },
  step: { minHeight: 40, minWidth: 54, alignItems: 'center', justifyContent: 'center', gap: 3 },
  direction: { fontSize: 11, fontWeight: '700', color: tint },
  plaque: {
    padding: 3,
    borderRadius: 17,
    borderWidth: 1.3,
    borderColor: '#D8B679',
    backgroundColor: '#082C3C',
    flex: 1,
    maxWidth: 216,
    boxShadow: '0px 4px 10px #00152940',
  },
  inlay: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#EBD09B66',
    borderRadius: 13,
    paddingHorizontal: 4,
    paddingVertical: 6,
    gap: 1,
  },
  stakes: { color: '#FFF6DE', fontWeight: '800', fontSize: 20, fontVariant: ['tabular-nums'] },
  detail: { color: '#D7F3F4', fontSize: 12, fontWeight: '600' },
});
