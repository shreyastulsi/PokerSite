import { useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { formatCents, type Friend, type TableSummary } from '@poker/protocol';
import { occupancy, buyIn, gameName, floorSeats } from '@/lib/floor';
import { stakeLabel } from '@/lib/lobby';
import { useLiveTable } from '@/lib/liveTable';
import { Avatar, Row } from './ui';
import { room } from './FloorSurface';

// Static renders of the game’s TableArt. Swiping between pages shouldn't
// mount hundreds of SVG primitives for every table on adjacent floors.
const model = room.night
  ? require('../../assets/room/felt-stars.webp')
  : require('../../assets/room/felt-ice.webp');

export function Portraits({ friends, size }: { friends: Friend[]; size: number }) {
  return (
    <Row gap={0}>
      {friends.slice(0, 3).map(({ user }, i) => (
        <View
          key={user.id}
          style={{
            borderRadius: size,
            borderWidth: 1,
            borderColor: room.paper,
            marginLeft: i ? -size * 0.27 : 0,
          }}
        >
          <Avatar user={user} size={size - 2} />
        </View>
      ))}
    </Row>
  );
}

// Keep the lobby quiet as turns change. Only public seat assignments and
// stacks are displayed, with a fixed marker for friends.
export function FloorTable({
  table: t,
  art,
  height,
  friends,
  visible,
  mine,
  preview,
  open,
}: {
  table: TableSummary;
  art: number;
  height: number;
  friends?: Friend[];
  visible: boolean;
  mine: boolean;
  preview: (t: TableSummary) => void;
  open: (t: TableSummary) => void;
}) {
  const c = t.config;
  const view = useLiveTable(t.id, visible);
  const seats = view?.seats;
  const occupied = seats?.filter((s) => s.status !== 'empty').length ?? t.seated;
  const count = occupancy(occupied, c.seats);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const compact = c.seats >= 7 || height < 100;
  const positions = useMemo(() => floorSeats(art, height, c.seats), [art, height, c.seats]);
  const players = seats
    ?.filter((s) => s.user)
    .map((s) => 'Seat ' + (s.seat + 1) + ', ' + s.user?.username + ', ' + formatCents(s.stack));
  const previewLabel = [
    'Preview ' + c.name,
    t.groupName,
    stakeLabel(c),
    gameName(t),
    count,
    buyIn(t) + ' buy-in',
    c.bombPot.enabled && 'Bomb pots',
    c.straddle && 'Straddle',
    c.ante && formatCents(c.ante) + ' ante',
    ...(players ?? []),
  ]
    .filter(Boolean)
    .join(', ');
  const action = mine ? 'Your seat' : 'Join';
  // iOS can deliver only start and end on a fast flick.
  const startTap = ({ nativeEvent: e }: GestureResponderEvent) => {
    pressStart.current = { x: e.pageX, y: e.pageY };
  };
  const finishTap = ({ nativeEvent: e }: GestureResponderEvent, go: typeof preview) => {
    const start = pressStart.current;
    pressStart.current = null;
    if (start && Math.hypot(e.pageX - start.x, e.pageY - start.y) > 12) return;
    go(t);
  };
  return (
    <View
      testID={'table-card-' + t.id}
      style={{ width: art, height, alignItems: 'center', justifyContent: 'center' }}
    >
      <Pressable
        testID={'preview-' + t.id}
        accessibilityRole="button"
        accessibilityLabel={previewLabel}
        onPressIn={startTap}
        onPress={(e) => finishTap(e, preview)}
        style={({ pressed }) => [StyleSheet.absoluteFill, pressed && styles.pressed]}
      >
        <View style={styles.shadow} />
        <Image source={model} style={StyleSheet.absoluteFill} contentFit="fill" />
        {seats?.map((s) => {
          const pos = positions[s.seat];
          if (!pos) return null;
          const stack = formatCents(s.stack);
          const friend = friends?.some((f) => f.user.id === s.user?.id);
          const where = { left: pos.x, top: pos.y };
          if (!s.user)
            return (
              <View
                key={s.seat}
                testID={'seat-' + t.id + '-' + s.seat}
                style={[styles.empty, where, s.status !== 'empty' && styles.held]}
              />
            );
          return (
            <View
              key={s.seat}
              testID={'seat-' + t.id + '-' + s.seat}
              style={[
                styles.player,
                where,
                {
                  width: pos.width,
                  height: pos.height,
                  marginLeft: -pos.width / 2,
                  marginTop: -pos.height / 2,
                },
                friend && styles.friend,
              ]}
            >
              <Text
                style={[styles.name, compact && styles.small, friend && styles.friendText]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.88}
                maxFontSizeMultiplier={1.1}
              >
                {s.user.username}
              </Text>
              <Text
                style={[
                  styles.stack,
                  compact && styles.small,
                  { fontSize: Math.min(compact ? 9 : 9.5, (pos.width - 6) / (0.68 * stack.length)) },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.1}
              >
                {stack}
              </Text>
            </View>
          );
        })}
      </Pressable>
      {(mine || occupied < c.seats) && (
        <Pressable
          testID={'join-' + t.id}
          accessibilityRole="button"
          accessibilityLabel={action + ', ' + c.name + ', ' + count + ', ' + buyIn(t) + ' buy-in'}
          onPressIn={startTap}
          onPress={(e) => finishTap(e, open)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <Text
            maxFontSizeMultiplier={1.15}
            adjustsFontSizeToFit
            numberOfLines={1}
            style={[styles.label, { width: Math.min(56, art * 0.32) }]}
          >
            {action}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.65 },
  shadow: {
    position: 'absolute',
    left: '10%',
    right: '10%',
    height: '66%',
    bottom: '9%',
    borderRadius: 60,
    backgroundColor: '#0B2437',
    boxShadow: room.night ? '0px 6px 10px 1px #02090F99' : '0px 6px 9px 1px #102E495C',
  },
  empty: {
    position: 'absolute',
    width: 12,
    height: 12,
    marginLeft: -6,
    marginTop: -6,
    borderRadius: 6,
    borderWidth: 1.25,
    borderColor: room.night ? '#BADCED' : '#FFFFFF',
    backgroundColor: room.night ? '#0A1E38' : '#246A94',
    boxShadow: '0px 1px 3px #07152155',
  },
  held: { backgroundColor: room.muted },
  player: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 1,
    borderRadius: 9,
    borderColor: room.night ? '#6189BC' : '#598DAD',
    borderWidth: 1,
    backgroundColor: room.night ? '#09172E' : '#EDF8FF',
    boxShadow: '0px 2px 4px #0618374A',
  },
  name: { color: room.ink, fontWeight: '600', fontSize: 9.5, lineHeight: 11, letterSpacing: -0.12 },
  stack: {
    color: room.night ? '#BCE3FF' : '#114F71',
    fontSize: 9.5,
    fontWeight: '600',
    lineHeight: 11,
    fontVariant: ['tabular-nums'],
  },
  small: { fontSize: 9, lineHeight: 10 },
  friend: {
    borderColor: room.night ? '#EEC384' : '#B8873F',
    backgroundColor: room.night ? '#262330' : '#FFF0CF',
  },
  friendText: { color: room.night ? '#FFE1A8' : '#603B0F' },
  action: { minWidth: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  label: {
    color: room.night ? '#FFDF9E' : 'white',
    fontWeight: '700',
    fontSize: 14,
    letterSpacing: 0.1,
    paddingVertical: 5,
    textAlign: 'center',
    borderRadius: 15,
    overflow: 'hidden',
    backgroundColor: room.night ? '#081733BD' : '#06406DBD',
    borderColor: room.night ? '#F6D39587' : '#DFFBFFAF',
    borderWidth: 1,
  },
});
