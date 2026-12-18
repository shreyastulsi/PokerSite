import { useEffect, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { formatCents, type Friend, type TableSummary } from '@poker/protocol';
import { availability, buyIn, gameName } from '@/lib/floor';
import { seatsLabel, stakeLabel } from '@/lib/lobby';
import { useStore } from '@/lib/store';
import { hasCurrentView, subscribeTable } from '@/lib/socket';
import { Avatar, Row } from './ui';
import { Icon } from './Icons';
import { room } from './FloorSurface';

const model = room.night
  ? require('../../assets/room/midnight.webp')
  : require('../../assets/room/pearl.webp');

export function Portraits({
  friends,
  size,
  gold = false,
}: {
  friends: Friend[];
  size: number;
  gold?: boolean;
}) {
  return (
    <Row gap={0}>
      {friends.slice(0, 3).map(({ user }, i) => (
        <View
          key={user.id}
          style={{
            borderRadius: size,
            borderWidth: gold ? 1.5 : 1,
            borderColor: gold ? '#F5C975' : room.paper,
            marginLeft: i ? -size * 0.27 : 0,
          }}
        >
          <Avatar user={user} size={size - (gold ? 3 : 2)} />
        </View>
      ))}
    </Row>
  );
}

// Only the six visible tables need subscriptions. Card and bet updates
// leave the selected seat IDs unchanged and do not redraw the room.
function useChairs(id: string, visible: boolean) {
  useEffect(() => (visible ? subscribeTable(id) : undefined), [id, visible]);
  const seats = useStore((s) =>
    visible && s.connected && hasCurrentView(id)
      ? s.tables[id]?.seats
          .map((seat) => seat.user?.id ?? (seat.status === 'empty' ? '' : 'reserved'))
          .join('|')
      : undefined,
  );
  return seats?.split('|');
}

export function FloorTable({
  table: t,
  art,
  height,
  friends,
  visible,
  showName,
  showGame,
  mine,
  preview,
  open,
}: {
  table: TableSummary;
  art: number;
  height: number;
  friends?: Friend[];
  visible: boolean;
  showName: boolean;
  showGame: boolean;
  mine: boolean;
  preview: (t: TableSummary) => void;
  open: (t: TableSummary) => void;
}) {
  const c = t.config;
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const seats = useChairs(t.id, visible);
  const free = Math.max(0, c.seats - (seats?.filter(Boolean).length ?? t.seated));
  const here = friends?.filter((f) => !seats || seats.includes(f.user.id)) ?? [];
  const details = [
    c.bombPot.enabled && 'Bomb pots',
    c.straddle && 'Straddle',
    !!c.ante && formatCents(c.ante) + ' ante',
  ]
    .filter(Boolean)
    .join(' · ');
  const format = showGame ? (c.game === 'PLO4' ? 'PLO · ' : 'Hold’em · ') : '';
  const full = !mine && !free;
  const action = mine ? 'Your seat' : full ? 'Full' : 'Join · ' + free + ' open';
  const short = height < 98;
  const rail = showName ? c.name : details;
  const spec = format + seatsLabel(c.seats) + (showName && details ? ' · ' + details : '');
  // iOS may deliver a flick as a start and end with no intermediate move.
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
    <View style={{ width: art }}>
      <Pressable
        testID={'table-card-' + t.id}
        accessibilityRole="button"
        accessibilityLabel={[
          'Preview ' + c.name,
          t.groupName,
          stakeLabel(c),
          gameName(t),
          details,
          availability({ ...t, seated: c.seats - free }),
          buyIn(t) + ' buy-in',
          mine ? 'Your seat' : '',
          here.map((f) => f.user.displayName).join(', '),
        ]
          .filter(Boolean)
          .join(', ')}
        onPressIn={startTap}
        onPress={(e) => finishTap(e, preview)}
        style={({ pressed }) => [
          { height, justifyContent: 'center', alignItems: 'center' },
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.shadow} />
        <Image source={model} style={StyleSheet.absoluteFill} contentFit="fill" />
        {!!here.length && <View style={styles.gold} />}
        <View style={[styles.felt, { top: height * 0.235, bottom: height * 0.195 }]}>
          <Text
            style={[styles.price, { fontSize: short ? 17 : 21 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.1}
          >
            {stakeLabel(c).replace('/', ' / ')}
          </Text>
          <Text
            style={[styles.spec, { fontSize: short ? 11 : 12.5 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.1}
          >
            {spec}
          </Text>
        </View>
        <View style={styles.rail}>
          {!!here.length && (
            <Portraits friends={rail ? here.slice(0, 1) : here} gold size={Math.min(32, height * 0.29)} />
          )}
          {!!rail && (
            <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1} style={styles.flag}>
              {rail}
            </Text>
          )}
        </View>
      </Pressable>
      <Row gap={3} style={{ height: 44 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Preview ' + c.name}
          testID={'preview-' + t.id}
          onPressIn={startTap}
          onPress={(e) => finishTap(e, preview)}
          style={({ pressed }) => [styles.action, { flex: 0.78 }, pressed && styles.pressed]}
        >
          {art >= 150 && <Icon name="eye" size={14} color={room.ink} />}
          <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.15} style={styles.label}>
            Preview
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action + ', ' + c.name + ', ' + buyIn(t) + ' buy-in'}
          testID={'join-' + t.id}
          disabled={full}
          onPressIn={startTap}
          onPress={(e) => finishTap(e, open)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <View style={[styles.join, full && styles.full]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.15}
              style={[styles.label, { color: full ? room.muted : room.contrast, fontWeight: '700' }]}
            >
              {action}
            </Text>
          </View>
        </Pressable>
      </Row>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.68 },
  shadow: {
    position: 'absolute',
    left: '9%',
    right: '9%',
    height: '33%',
    bottom: '9%',
    borderRadius: 60,
    backgroundColor: '#0B2437',
    boxShadow: room.night ? '0px 9px 14px 3px #02090F' : '0px 8px 11px 3px #18324766',
  },
  gold: {
    position: 'absolute',
    left: '5.8%',
    right: '5.8%',
    top: '21.4%',
    bottom: '19.2%',
    borderRadius: 100,
    borderWidth: 1.5,
    borderColor: '#F8C56E',
  },
  felt: { position: 'absolute', width: '77%', alignItems: 'center', justifyContent: 'center', gap: 1 },
  price: { color: '#FFF6DE', fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif', letterSpacing: -0.3 },
  spec: { color: '#F7FBFF', fontWeight: '600' },
  rail: {
    position: 'absolute',
    top: '-3%',
    height: '25%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '94%',
    gap: 2,
  },
  flag: {
    fontSize: 10,
    fontWeight: '700',
    color: room.ink,
    paddingHorizontal: 6,
    paddingVertical: 1,
    backgroundColor: room.paper,
    overflow: 'hidden',
    borderRadius: 9,
    borderColor: room.edge,
    borderWidth: 1,
    flexShrink: 1,
  },
  action: {
    height: 44,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  join: {
    width: '100%',
    height: 33,
    backgroundColor: room.accent,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    boxShadow: '0px 2px 4px #0B28451F',
  },
  full: {
    backgroundColor: 'transparent',
    borderColor: room.muted,
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: 'none',
  },
  label: { fontSize: 12, letterSpacing: -0.15, fontWeight: '600', color: room.ink, flexShrink: 1 },
});
