import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PanResponderCallbacks,
  type ViewStyle,
} from 'react-native';
import type { Friend, TableSummary } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { FloorSurface, room } from './FloorSurface';
import { FloorTable } from './FloorTable';
import { dragAxis, floorPages, floorLayout, floorRows, type FloorGroup } from '@/lib/floor';
const native = Platform.OS !== 'web';
const limit = (n: number, max: number) => Math.max(0, Math.min(max, n));
export type FloorActions = {
  groups: FloorGroup[];
  showGame: boolean;
  active: boolean;
  mine: Set<string>;
  numbers: Map<string, string>;
  friendsAt: Map<string, Friend[]>;
  jump?: { key: string };
  animate: boolean;
  open: (t: TableSummary) => void;
  preview: (t: TableSummary) => void;
};

type Props = FloorActions & {
  level: string;
  visit: (key: string) => void;
  onRange: (price: string) => void;
};

function Pager({
  group,
  position,
  last,
  step,
}: {
  group: string;
  position: number;
  last: number;
  step: (by: number) => void;
}) {
  const arrow = (back: boolean) => {
    const disabled = back ? position === 0 : position === last;
    return (
      <Pressable
        testID={(back ? 'previous-games-' : 'next-games-') + group}
        accessibilityRole="button"
        accessibilityLabel={back ? 'Previous games' : 'Next games'}
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={() => step(back ? -1 : 1)}
        style={({ pressed }) => [
          styles.arrow,
          { opacity: disabled ? 0.24 : pressed ? 0.5 : 1, transform: [{ rotate: back ? '180deg' : '0deg' }] },
        ]}
      >
        <Icon name="go" color={room.ink} size={15} />
      </Pressable>
    );
  };
  return (
    <View style={styles.pager}>
      {arrow(true)}
      {last < 9 ? (
        Array.from({ length: last + 1 }, (_, i) => (
          <View key={i} style={[styles.dot, i === position && { width: 13, backgroundColor: room.accent }]} />
        ))
      ) : (
        <Text style={styles.range}>
          {position + 1} / {last + 1}
        </Text>
      )}
      {arrow(false)}
    </View>
  );
}

function Terrace({
  actions,
  group,
  width,
  height,
  rise,
  offset,
  position,
  delta,
}: {
  actions: FloorActions;
  group: FloorGroup;
  width: number;
  height: number;
  rise: Animated.Value;
  offset: Animated.Value;
  position: number;
  delta: number;
}) {
  const pages = floorPages(group, floorRows(height));
  const active = delta === 0;
  const phase = rise.interpolate({
    inputRange: [delta - 1, delta, delta + 1],
    outputRange: [-1, 0, 1],
    extrapolate: 'clamp',
  });
  const fade = phase.interpolate({ inputRange: [-1, -0.65, 0, 0.65, 1], outputRange: [0, 0.32, 1, 0.32, 0] });
  return (
    <Animated.View
      testID={'stake-' + group.key}
      pointerEvents={active ? 'auto' : 'none'}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, { opacity: fade }]}
    >
      <Animated.View
        testID={'games-' + group.key}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width,
          height,
          transform: [
            { translateX: active ? Animated.multiply(offset, -width) : -position * width },
            { translateY: Animated.multiply(phase, -height * 0.68) },
          ],
        }}
      >
        {pages.map((page, i) => {
          const visible = active && i === position;
          if (Math.abs(i - position) > (active ? 1 : 0)) return null;
          const plan = floorLayout(width, height, pages.length, page.rows.length);
          return (
            <View
              key={page.key}
              style={{
                position: 'absolute',
                left: i * width,
                width,
                height: plan.space,
                justifyContent: 'center',
                paddingHorizontal: plan.inset,
              }}
              pointerEvents={visible ? 'auto' : 'none'}
              accessibilityElementsHidden={!visible}
              importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
            >
              {page.rows.map(({ games, key }, r) => {
                const titles = key === 'split' ? games : games.slice(0, 1);
                const previous = page.rows[r - 1];
                const showFormat = actions.showGame && key !== previous?.key;
                const solo = games.length === 1 && page.rows.length < 3;
                const art = solo
                  ? Math.min(width - 2 * plan.inset, page.rows.length === 1 ? 295 : 228)
                  : plan.art;
                const artHeight = solo ? Math.min(art * 0.55, plan.row - 42) : plan.artHeight;
                return (
                  <View key={games[0].id} style={{ height: plan.row, justifyContent: 'center' }}>
                    {showFormat && (
                      <View style={{ flexDirection: 'row', gap: plan.gap }}>
                        {titles.map(({ config }) => (
                          <View key={config.game} style={styles.heading}>
                            <Text maxFontSizeMultiplier={1.25} style={styles.format}>
                              {config.game === 'PLO4' ? 'PLO' : 'Hold’em'}
                            </Text>
                            <View style={styles.line} />
                          </View>
                        ))}
                      </View>
                    )}
                    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: plan.gap }}>
                      {games.map((t) => (
                        <FloorTable
                          key={t.id}
                          table={t}
                          height={artHeight}
                          art={art}
                          open={actions.open}
                          visible={visible && actions.active}
                          mine={actions.mine.has(t.id)}
                          preview={actions.preview}
                          friends={actions.friendsAt.get(t.id)}
                        />
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })}
      </Animated.View>
    </Animated.View>
  );
}

// React Native keeps velocity and touch history inside the responder.
// Update the callbacks after commits without interrupting a drag during a poll.
function createFloorPan() {
  let handlers: PanResponderCallbacks = {};
  const responder = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (e, g) =>
      handlers.onMoveShouldSetPanResponderCapture?.(e, g) ?? false,
    onPanResponderGrant: (e, g) => handlers.onPanResponderGrant?.(e, g),
    onPanResponderMove: (e, g) => handlers.onPanResponderMove?.(e, g),
    onPanResponderRelease: (e, g) => handlers.onPanResponderRelease?.(e, g),
    onPanResponderTerminate: (e, g) => handlers.onPanResponderTerminate?.(e, g),
  });
  return {
    panHandlers: responder.panHandlers,
    update: (callbacks: PanResponderCallbacks) => {
      handlers = callbacks;
    },
  };
}

function Mountain(props: Props & { width: number; height: number }) {
  const { groups, level, visit, animate, width, height } = props;
  const index = Math.max(
    0,
    groups.findIndex((g) => g.key === level),
  );
  const group = groups[index];
  const capacity = floorRows(height);
  const pages = floorPages(group, capacity);
  const last = pages.length - 1;
  const { space } = floorLayout(width, height, pages.length, capacity);
  const [positions, setPositions] = useState<Record<string, number>>({});
  const position = limit(positions[group.key] ?? 0, last);
  const [offset] = useState(() => new Animated.Value(0));
  const [rise] = useState(() => new Animated.Value(0));
  const drag = useRef<'horizontal' | 'vertical' | null>(null);
  const moving = useRef(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef<React.ComponentRef<typeof View>>(null);
  const focused = pages[position].range;
  const { onRange } = props;
  useLayoutEffect(() => onRange(focused), [focused, onRange]);
  const prev = index > 0;
  const next = index < groups.length - 1;
  useLayoutEffect(() => {
    rise.setValue(0);
    offset.setValue(position);
    moving.current = false;
    drag.current = null;
  }, [group.key, position, last, offset, rise, width, height]);
  useEffect(
    () => () => {
      rise.stopAnimation();
      offset.stopAnimation();
    },
    [rise, offset],
  );

  function settle(axis: 'vertical' | 'horizontal', step: number) {
    if (moving.current) return;
    const climb = axis === 'vertical';
    const to = climb ? limit(index + step, groups.length - 1) - index : limit(position + step, last);
    const value = climb ? rise : offset;
    const done = () => {
      moving.current = false;
      if (climb && to) visit(groups[index + to].key);
      if (!climb && to !== position) setPositions((p) => ({ ...p, [group.key]: to }));
    };
    if (!animate) {
      value.setValue(to);
      done();
      return;
    }
    moving.current = true;
    Animated.timing(value, {
      toValue: to,
      duration: climb && to ? 400 : 215,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: native,
    }).start(({ finished }) => {
      if (finished) done();
      else moving.current = false;
    });
  }
  function finishDrag(dx: number, dy: number, vx = 0, vy = 0) {
    const axis = drag.current ?? dragAxis(dx, dy);
    drag.current = null;
    if (axis === 'vertical') {
      const enough = Math.abs(dy) > Math.max(42, space * 0.15) || (Math.abs(vy) > 0.55 && Math.abs(dy) > 24);
      settle(axis, enough ? -Math.sign(dy) : 0);
    }
    if (axis === 'horizontal') {
      const enough = Math.abs(dx) > width * 0.2 || Math.abs(vx) > 0.38;
      settle(axis, enough ? -Math.sign(dx) : 0);
    }
  }
  // One responder owns both directions. The initial intent stays locked
  // through release so a diagonal flick across tables cannot change price.
  const [pan] = useState(createFloorPan);
  useLayoutEffect(() => {
    pan.update({
      onMoveShouldSetPanResponderCapture: (_, g) => {
        if (moving.current) return false;
        drag.current ??= dragAxis(g.dx, g.dy);
        return !!drag.current;
      },
      onPanResponderGrant: () => {
        touch.current = null;
      },
      onPanResponderMove: (_, g) => {
        drag.current ??= dragAxis(g.dx, g.dy);
        if (!animate) return;
        if (drag.current === 'vertical')
          rise.setValue(Math.max(prev ? -1 : 0, Math.min(next ? 1 : 0, -g.dy / (space * 0.78))));
        if (drag.current === 'horizontal') offset.setValue(limit(position - g.dx / width, last));
      },
      onPanResponderRelease: (_, g) => {
        finishDrag(g.dx, g.dy, g.vx, g.vy);
      },
      onPanResponderTerminate: () => {
        if (drag.current) settle(drag.current, 0);
        drag.current = null;
      },
    });
  });
  const wheelAt = useRef(0);
  useEffect(() => {
    if (native || !frame.current) return;
    const node = frame.current as unknown as HTMLElement;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey) return;
      e.preventDefault();
      const axis = dragAxis(e.deltaX, e.deltaY);
      if (!axis || moving.current || Date.now() - wheelAt.current < 460) return;
      wheelAt.current = Date.now();
      settle(axis, Math.sign(axis === 'vertical' ? e.deltaY : e.deltaX));
    }
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  });

  return (
    <>
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none" testID="floor-pan">
        <View
          ref={frame}
          onTouchStart={({ nativeEvent: e }) => {
            touch.current = e.touches.length === 1 ? { x: e.pageX, y: e.pageY } : null;
          }}
          onTouchCancel={() => {
            touch.current = null;
          }}
          onTouchEnd={({ nativeEvent: e }) => {
            // A fast flick can be delivered as just start/end. Once the
            // responder owns a drag it clears this fallback in onGrant.
            const start = touch.current;
            touch.current = null;
            if (start) finishDrag(e.pageX - start.x, e.pageY - start.y);
          }}
          style={[styles.field, { height: height }, !native && ({ touchAction: 'none' } as ViewStyle)]}
          {...pan.panHandlers}
        >
          <FloorSurface />
          {groups.map(
            (g, i) =>
              Math.abs(i - index) <= 1 && (
                <Terrace
                  key={g.key}
                  actions={props}
                  group={g}
                  width={width}
                  height={height}
                  rise={rise}
                  offset={offset}
                  delta={i - index}
                  position={limit(positions[g.key] ?? 0, floorPages(g, capacity).length - 1)}
                />
              ),
          )}
          {last > 0 && (
            <Pager
              group={group.key}
              position={position}
              last={last}
              step={(by) => settle('horizontal', by)}
            />
          )}
        </View>
      </View>
    </>
  );
}
export function PokerFloor(props: Props) {
  const [size, resize] = useState({ width: 0, height: 0 });
  return (
    <View style={styles.frame} testID="poker-floor" onLayout={(e) => resize(e.nativeEvent.layout)}>
      {size.width > 0 && size.height > 0 && <Mountain {...props} {...size} />}
    </View>
  );
}
const styles = StyleSheet.create({
  frame: { flex: 1, overflow: 'hidden' },
  field: { overflow: 'hidden' },
  heading: {
    flex: 1,
    height: 22,
    marginBottom: 13,
    paddingHorizontal: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  format: { fontSize: 16, fontWeight: '600', letterSpacing: -0.35, color: room.ink },
  line: { height: 1, flex: 1, backgroundColor: room.ink, opacity: 0.2 },
  range: { fontSize: 12, fontWeight: '700', color: room.ink, textAlign: 'center', lineHeight: 21 },
  pager: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 36,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
  },
  arrow: { width: 48, height: 36, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: room.muted, opacity: 0.75 },
});
