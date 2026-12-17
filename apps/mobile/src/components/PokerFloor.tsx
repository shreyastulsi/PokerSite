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
import type { Friend, TableSummary } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { Crossing, FloorSurface } from './FloorSurface';
import {
  availability,
  buyIn,
  formatLabel,
  gameName,
  floorPages,
  floorDimensions,
  type FloorGroup,
} from '@/lib/floor';
import { colors, themeName } from '@/theme';
import { alpha } from '@/lib/colorMix';

import { furniture } from './floorModels';
const night = themeName === 'dark';
const stakeColor = night ? colors.positive : colors.accent;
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
  numbers: Map<string, string>;
  friendsAt: Map<string, Friend[]>;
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
  friends,
  rowHasFriends,
  number,
  group,
  open,
  preview,
  mine,
}: Pick<FloorActions, 'open' | 'preview'> & {
  t: TableSummary;
  art: number;
  far: boolean;
  compact: boolean;
  friends?: Friend[];
  rowHasFriends: boolean;
  number?: string;
  group: FloorGroup;
  mine: boolean;
}) {
  const c = t.config;
  const seats = mine ? 'Your seat' : availability(t, compact);
  const who = friends?.map((f) => f.user.displayName).join(', ');
  const full = t.seated >= c.seats && !mine;
  return (
    <View style={{ width: '100%' }}>
      <Pressable
        testID={'table-card-' + t.id}
        accessibilityRole="button"
        accessibilityLabel={`Open ${number}, ${c.name}, ${t.groupName}, ${group.title}, ${gameName(t)}, ${seats}, buy-in ${buyIn(t)}${who ? ', friends: ' + who : ''}`}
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
        <View
          style={[
            styles.tag,
            compact && { paddingVertical: 4, paddingLeft: 7 },
            rowHasFriends && { minHeight: compact ? 58 : 66 },
            !!who && { borderColor: colors.accent },
          ]}
        >
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.84}
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            style={[styles.available, compact && { fontSize: 12 }, full && { color: colors.textDim }]}
          >
            {seats}
          </Text>
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.84}
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            style={[styles.sub, compact && { fontSize: 10.5 }]}
          >
            {number} {formatLabel(t)}
          </Text>
          {!!who && (
            <View style={styles.who}>
              <Icon name="social" color={colors.accent} size={14} />
              <Text style={styles.friend} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                {who}
              </Text>
            </View>
          )}
        </View>
      </Pressable>
      <Pressable
        testID={'preview-' + t.id}
        accessibilityRole="button"
        accessibilityLabel={'Preview ' + number + ', ' + c.name}
        onPress={() => preview(t)}
        style={styles.eye}
      >
        <Icon name="eye" color={colors.accent} size={18} />
      </Pressable>
    </View>
  );
}

export type FloorTools = {
  filterCount: number;
  playing: number;
  showFilters: () => void;
  showFriends: () => void;
  choose: () => void;
};

export function FloorBar({
  tools,
  compact,
  children,
}: {
  tools: FloorTools;
  compact: boolean;
  children?: React.ReactNode;
}) {
  function tool(friends: boolean) {
    const label = friends ? 'Friends' : 'Filters';
    const count = friends ? tools.playing : tools.filterCount;
    const color = count ? colors.accent : colors.textDim;
    return (
      <Pressable
        accessibilityRole="button"
        testID={friends ? 'friends-playing' : 'filters-toggle'}
        accessibilityLabel={friends ? `Friends playing, ${count}. Preview a game` : `Filters, ${count} active`}
        onPress={friends ? tools.showFriends : tools.showFilters}
        style={({ pressed }) => [styles.tool, { opacity: pressed ? 0.6 : 1 }]}
      >
        <View style={styles.toolIcon}>
          <Icon name={friends ? 'social' : 'filter'} color={color} size={20} />
          {count > 0 && (
            <Text maxFontSizeMultiplier={1.1} style={styles.badge}>
              {count}
            </Text>
          )}
        </View>
        <Text maxFontSizeMultiplier={1.15} style={[styles.toolLabel, { color }]}>
          {label}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.rail, { height: compact ? 56 : 64 }]}>
      {tool(false)}
      <View style={styles.center}>
        {children ?? (
          <Pressable
            testID="jump-stakes"
            accessibilityRole="button"
            accessibilityLabel="Jump to stakes"
            style={styles.plaque}
            onPress={tools.choose}
          >
            <Text style={[styles.stakes, { fontSize: 15 }]}>Stakes ⌄</Text>
          </Pressable>
        )}
      </View>
      {tool(true)}
    </View>
  );
}

type PanelProps = FloorActions & {
  width: number;
  height: number;
  group: FloorGroup;
  index: number;
  go: (index: number) => void;
  tools: FloorTools;
};
type ScrollHandle = React.ComponentRef<typeof ScrollView>;
const webSnap =
  Platform.OS === 'web' ? ({ scrollSnapAlign: 'start', scrollSnapStop: 'always' } as ViewStyle) : undefined;
function Step({ back, disabled, onPress }: { back?: boolean; disabled: boolean; onPress: () => void }) {
  const name = back ? 'Lower stakes' : 'Higher stakes';
  return (
    <Pressable
      testID={name}
      accessibilityRole="button"
      accessibilityLabel={name}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.step, { opacity: disabled ? 0.32 : pressed ? 0.55 : 1 }]}
      onPress={onPress}
    >
      <View style={{ transform: [{ rotate: back ? '90deg' : '-90deg' }] }}>
        <Icon name="go" color={stakeColor} size={22} />
      </View>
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
  const firstGame = pages.slice(0, pageIndex).reduce((n, p) => n + p.games.length, 1);
  const lastGame = firstGame + page.games.length - 1;
  const pageButton = (delta: number) => {
    const next = pageIndex + delta;
    const disabled = next < 0 || next >= pages.length;
    const forward = delta > 0;
    return (
      <Pressable
        testID={(forward ? 'next-games-' : 'previous-games-') + group.key}
        accessibilityRole="button"
        accessibilityLabel={
          (forward ? 'Next games' : 'Previous games') + (disabled ? '' : ', ' + pages[next].range + ' buy-in')
        }
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={() => scroll.current?.scrollTo({ x: width * next, animated: animate })}
        style={({ pressed }) => [styles.turn, { opacity: disabled ? 0.24 : pressed ? 0.55 : 1 }]}
      >
        <View style={{ transform: [{ rotate: forward ? '0deg' : '180deg' }] }}>
          <Icon name="go" color={colors.accent} size={19} />
        </View>
      </Pressable>
    );
  };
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
                            friends={props.friendsAt.get(t.id)}
                            rowHasFriends={games.some((game) => props.friendsAt.has(game.id))}
                            number={props.numbers.get(t.id)}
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
            {pageButton(-1)}
            <Text
              testID={'games-count-' + group.key}
              style={styles.count}
              maxFontSizeMultiplier={1.2}
              accessibilityLabel={`Page ${pageIndex + 1} of ${pages.length}, tables ${firstGame} through ${lastGame} of ${group.games.length}`}
            >
              {firstGame === lastGame ? `Table ${firstGame}` : `Tables ${firstGame}–${lastGame}`} of{' '}
              {group.games.length}
            </Text>
            {pageButton(1)}
          </View>
        )}
        <FloorBar tools={props.tools} compact={compact}>
          <Step back disabled={!index} onPress={() => go(index - 1)} />
          <Pressable
            accessibilityRole="button"
            testID={'plaque-' + group.key}
            accessibilityLabel={group.title + ', ' + page.range + ' buy-in. Choose stakes'}
            onPress={props.tools.choose}
            style={({ pressed }) => [styles.plaque, { opacity: pressed ? 0.75 : 1 }]}
          >
            <View style={styles.price}>
              <Text adjustsFontSizeToFit numberOfLines={1} maxFontSizeMultiplier={1.13} style={styles.stakes}>
                {group.title}
              </Text>
              <Text style={styles.chevron}>⌄</Text>
            </View>
            <Text adjustsFontSizeToFit numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.detail}>
              {page.range} buy-in
            </Text>
          </Pressable>
          <Step disabled={index === groups.length - 1} onPress={() => go(index + 1)} />
        </FloorBar>
      </View>
    </View>
  );
}

export function PokerFloor(props: FloorActions & { tools: FloorTools }) {
  const { groups, jump, animate } = props;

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
    // Native paging animates directly. Long web scrolls can stop mid-level
    // when scroll snapping meets a modal closing, so jump directly on web.
    go(to, !!selected && animate && Platform.OS !== 'web');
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
    </View>
  );
}
const styles = StyleSheet.create({
  frame: { flex: 1, overflow: 'hidden' },
  tag: {
    width: '100%',
    minHeight: 48,
    justifyContent: 'center',
    paddingLeft: 10,
    paddingRight: 40,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: alpha(colors.border, 0.75),
    backgroundColor: alpha(colors.surface, 0.8),
  },
  sub: { marginTop: 2, color: colors.textDim, fontSize: 11.5, fontWeight: '600' },
  available: { fontWeight: '800', fontSize: 13, color: colors.text },
  who: { flexDirection: 'row', gap: 4, alignItems: 'center', marginTop: 2 },
  friend: { fontWeight: '700', fontSize: 12, color: colors.accent, flex: 1 },
  eye: {
    position: 'absolute',
    right: 0,
    bottom: 2,
    height: 44,
    width: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pager: { flexDirection: 'row', height: 44, alignItems: 'center', justifyContent: 'center', gap: 4 },
  turn: { height: 44, width: 48, alignItems: 'center', justifyContent: 'center' },
  count: { color: colors.text, fontWeight: '700', fontSize: 12, fontVariant: ['tabular-nums'] },
  tool: { alignItems: 'center', justifyContent: 'center', width: '18%', height: '100%', gap: 3 },
  toolIcon: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  toolLabel: { fontSize: 11, fontWeight: '700' },
  badge: { fontSize: 11, fontWeight: '800', color: colors.accent },
  rail: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    width: '95%',
    maxWidth: 500,
    borderWidth: 1,
    borderColor: night ? alpha(stakeColor, 0.42) : colors.border,
    borderRadius: 20,
    backgroundColor: alpha(colors.surface, 0.93),
  },
  center: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderColor: night ? alpha(stakeColor, 0.42) : colors.border,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  step: { alignItems: 'center', justifyContent: 'center', width: '18%', height: 48 },
  plaque: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  price: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  chevron: { color: stakeColor, fontSize: 15, fontWeight: '700' },
  stakes: { color: stakeColor, fontWeight: '800', fontSize: 16, fontVariant: ['tabular-nums'] },
  detail: { color: colors.textDim, fontSize: 12, fontWeight: '600' },
});
