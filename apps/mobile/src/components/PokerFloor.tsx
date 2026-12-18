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
import { dragAxis, floorColumns, floorLayout, floorRows, type FloorGroup } from '@/lib/floor';
const native = Platform.OS !== 'web';
const limit = (n: number, max: number) => Math.max(0, Math.min(max, n));
export type FloorActions = {
  groups: FloorGroup[];
  showGame: boolean;
  showName: (t: TableSummary) => boolean;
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

// Leave a little sky above the first rail while keeping three rows on tall phones.
function windowInset(height: number) {
  return Math.min(32, Math.max(0, (height - 445) * 0.23));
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
  const capacity = floorRows(height);
  const cols = floorColumns(group, capacity);
  const mixed = group.ranges.length > 1;
  const split = mixed && cols[position]?.range !== cols[position + 1]?.range;
  const rows = Math.max(...cols.map((c) => c.games.length));
  const skyline = windowInset(height);
  const { column, inset, art, artHeight, row, space, label } = floorLayout(
    width,
    height - skyline,
    cols.length,
    rows,
    split,
  );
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
      <View style={{ height: space, marginTop: skyline, overflow: 'hidden' }}>
        <Animated.View
          testID={'games-' + group.key}
          style={{
            position: 'absolute',
            top: 0,
            left: inset,
            height: space,
            width: column * cols.length,
            flexDirection: 'row',
            transform: [
              { translateX: active ? Animated.multiply(offset, -column) : -position * column },
              { translateY: Animated.multiply(phase, -space * 0.68) },
            ],
          }}
        >
          {cols.map((col, i) => {
            if (i < position - 2 || i > position + 3) return null;
            const visible = active && i >= position && i < position + 2;
            const boundary = i > 0 && col.range !== cols[i - 1].range;
            return (
              <View
                key={col.key}
                style={{ position: 'absolute', left: i * column, width: column, alignItems: 'center' }}
                accessibilityElementsHidden={!visible}
                importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
              >
                {boundary && <View style={styles.boundary} />}
                {split && (
                  <Text
                    maxFontSizeMultiplier={1.15}
                    style={[
                      styles.range,
                      { height: label, backgroundColor: room.paper, borderRadius: 10, paddingHorizontal: 7 },
                    ]}
                  >
                    {col.range} buy-in
                  </Text>
                )}
                {col.games.map((t) => {
                  return (
                    <View
                      key={t.id}
                      style={{ height: row, width: column, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <FloorTable
                        table={t}
                        height={artHeight}
                        art={art}
                        open={actions.open}
                        visible={visible && actions.active}
                        mine={actions.mine.has(t.id)}
                        preview={actions.preview}
                        showName={actions.showName(t)}
                        showGame={actions.showGame}
                        friends={actions.friendsAt.get(t.id)}
                      />
                    </View>
                  );
                })}
              </View>
            );
          })}
        </Animated.View>
      </View>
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
  const columns = floorColumns(group, capacity);
  const last = Math.max(0, columns.length - 2);
  const { column, space } = floorLayout(
    width,
    height - windowInset(height),
    columns.length,
    capacity,
    group.ranges.length > 1,
  );
  const [positions, setPositions] = useState<Record<string, { first: number; focusRight: boolean }>>({});
  const position = limit(positions[group.key]?.first ?? 0, last);
  const [offset] = useState(() => new Animated.Value(0));
  const [rise] = useState(() => new Animated.Value(0));
  const drag = useRef<'horizontal' | 'vertical' | null>(null);
  const moving = useRef(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef<React.ComponentRef<typeof View>>(null);
  const price = columns[position].range;
  const side = columns[position + 1]?.range;
  // Across a buy-in boundary both columns are labelled. Keep the bar
  // on the range we moved toward, including when we revisit this stake.
  const focused = side && positions[group.key]?.focusRight ? side : price;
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
      if (!climb && to !== position)
        setPositions((p) => ({ ...p, [group.key]: { first: to, focusRight: to > position } }));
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
      const n = Math.round(Math.abs(dx) / column);
      const enough = Math.abs(dx) > column * 0.23 || Math.abs(vx) > 0.38;
      settle(axis, enough ? -Math.sign(dx) * Math.max(1, n) : 0);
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
        if (drag.current === 'horizontal') offset.setValue(limit(position - g.dx / column, last));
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
          <FloorSurface width={width} height={height} level={group.key} animate={animate && props.active} />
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
                  position={limit(
                    positions[g.key]?.first ?? 0,
                    Math.max(0, floorColumns(g, capacity).length - 2),
                  )}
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
  boundary: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 8,
    width: 1,
    backgroundColor: room.edge,
  },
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
