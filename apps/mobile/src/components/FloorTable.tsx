import { useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import { formatCents, type Friend, type TableSummary } from '@poker/protocol';
import { occupancy, buyIn, gameName, floorSeats, floorButtons } from '@/lib/floor';
import { stakeLabel } from '@/lib/lobby';
import { useLiveTable } from '@/lib/liveTable';
import { Icon } from './Icons';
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

// Only a server-confirmed empty seat gets a plus. Reserved and away seats
// stay occupied, and changing turns never changes the markers.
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
  const seats = useLiveTable(t.id, visible)?.seats;
  const occupied = seats?.filter((s) => s.status !== 'empty').length ?? t.seated;
  const count = occupancy(occupied, c.seats);
  const spokenCount = occupied + ' of ' + c.seats + ' seats occupied';
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const buttons = floorButtons(art);
  const positions = useMemo(() => floorSeats(art, height, c.seats), [art, height, c.seats]);
  const previewLabel = [
    'Preview ' + c.name,
    t.groupName,
    stakeLabel(c),
    gameName(t),
    spokenCount,
    buyIn(t) + ' buy-in',
    c.bombPot.enabled && 'Bomb pots',
    c.straddle && 'Straddle',
    c.ante && formatCents(c.ante) + ' ante',
    ...(seats ?? []).map(
      (s) =>
        'Seat ' + (s.seat + 1) + ', ' + (s.status === 'empty' ? 'open' : (s.user?.username ?? 'reserved')),
    ),
  ]
    .filter(Boolean)
    .join(', ');
  const action = mine ? 'Return' : 'Join';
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
      style={{
        width: art,
        height,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Pressable
        accessible={false}
        focusable={false}
        onPressIn={startTap}
        onPress={(e) => finishTap(e, preview)}
        style={({ pressed }) => [StyleSheet.absoluteFill, pressed && styles.pressed]}
      >
        <View style={styles.shadow} />
        <Image source={model} style={StyleSheet.absoluteFill} contentFit="fill" />
        {seats?.map((s) => {
          const pos = positions[s.seat];
          if (!pos) return null;
          const available = s.status === 'empty';
          const friend = !available && friends?.some((f) => f.user.id === s.user?.id);
          const { x, y, diameter } = pos;
          return (
            <View
              key={s.seat}
              testID={'seat-' + t.id + '-' + s.seat}
              style={[
                styles.seat,
                { left: x - diameter / 2, top: y - diameter / 2, width: diameter, height: diameter },
                available ? styles.empty : friend ? styles.friend : styles.taken,
              ]}
            >
              <Icon
                name={available ? 'plus' : 'me'}
                color={available ? '#FFFEFA' : room.night ? '#09223B' : '#201F1D'}
                size={diameter - 6}
                strokeWidth={available ? 2.7 : 2.3}
              />
            </View>
          );
        })}
      </Pressable>
      <Text
        testID={'occupancy-' + t.id}
        accessible={false}
        pointerEvents="none"
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.1}
        style={[styles.count, { fontSize: buttons.icon, width: buttons.offset * 2 - buttons.icon - 8 }]}
      >
        {count}
      </Text>
      <Pressable
        testID={'preview-' + t.id}
        accessibilityRole="button"
        accessibilityLabel={previewLabel}
        onPressIn={startTap}
        onPress={(e) => finishTap(e, preview)}
        style={({ pressed }) => [
          styles.action,
          { left: art / 2 - buttons.offset - buttons.target / 2, width: buttons.target },
          pressed && styles.pressed,
        ]}
      >
        <Icon name="eye" size={buttons.icon} color={room.night ? '#D5EEFF' : room.ink} />
      </Pressable>
      {(mine || occupied < c.seats) && (
        <Pressable
          testID={'join-' + t.id}
          accessibilityRole="button"
          accessibilityLabel={action + ', ' + c.name + ', ' + spokenCount + ', ' + buyIn(t) + ' buy-in'}
          onPressIn={startTap}
          onPress={(e) => finishTap(e, open)}
          style={({ pressed }) => [
            styles.action,
            { right: art / 2 - buttons.offset - buttons.target / 2, width: buttons.target },
            pressed && styles.pressed,
          ]}
        >
          <Svg width={buttons.icon} height={buttons.icon} viewBox="0 0 24 24">
            <Path
              d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5M3 12h12m-5-5 5 5-5 5"
              fill="none"
              stroke={room.night ? '#FFE0A2' : room.gold}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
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
    backgroundColor: room.night ? '#0B2437' : '#A49379',
    boxShadow: room.night ? '0px 6px 10px 1px #02090F99' : '0px 6px 9px 1px #49351E45',
  },
  seat: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1.5,
    boxShadow: '0px 1px 3px #14131142',
  },
  empty: {
    backgroundColor: room.night ? '#0C223D' : '#242626',
    borderColor: room.night ? '#C1E5F9' : '#FFF8EB',
  },
  taken: {
    backgroundColor: room.night ? '#D9F1FF' : '#FFFFFF',
    borderColor: room.night ? '#143752' : '#554C3C',
  },
  friend: { backgroundColor: '#FFDA93', borderColor: '#65471F' },
  action: { position: 'absolute', height: 44, justifyContent: 'center', alignItems: 'center' },
  count: {
    color: room.night ? '#FFFFFF' : room.ink,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    letterSpacing: -0.5,
  },
});
