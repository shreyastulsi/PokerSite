import { memo, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { formatCents, type Friend, type TableSummary } from '@poker/protocol';
import { availability, buyIn, gameName } from '@/lib/floor';
import { stakeLabel } from '@/lib/lobby';
import { useStore } from '@/lib/store';
import { hasCurrentView, subscribeTable } from '@/lib/socket';
import { Avatar } from '@/components/ui';
import { colors, themeName } from '@/theme';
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

// Chair centres in the original 360-wide renders, clockwise from the near edge.
const chairs: Record<number, number[][]> = {
  2: [
    [36, 76],
    [323, 76],
  ],
  6: [
    [119, 126],
    [36, 76],
    [119, 17],
    [241, 17],
    [323, 76],
    [241, 126],
  ],
  9: [
    [141, 132],
    [54, 101],
    [36, 53],
    [96, 16],
    [180, 13],
    [264, 16],
    [324, 53],
    [306, 101],
    [219, 132],
  ],
};
const coats = ['#315678', '#98604B', '#316E79', '#544A76', '#995F38'];
const Guest = memo(function Guest({
  id,
  size,
  back,
  flip,
}: {
  id: string;
  size: number;
  back: boolean;
  flip: boolean;
}) {
  const seed = Array.from(id).reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const jacket = coats[seed % coats.length];
  const face = ['#BF805C', '#E9B58A', '#915B43', '#F1C8AD'][seed % 4];
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <G transform={flip ? 'translate(32 0) scale(-1 1)' : undefined}>
        <Path fill="#112941" d="M1 28Q1 15 16 15T31 28Q16 34 1 28Z" />
        <Path fill={jacket} d="M2 27Q3 17 16 17T30 27Q16 32 2 27Z" />
        <Path fill="#D2E2E4" d="M7 18Q16 15 25 18Q21 25 11 23Z" />
        <Circle cx="16" cy="13" r="8.7" fill={back ? '#3B3031' : face} />
        {!back && (
          <>
            <Circle cx="15" cy="14" r="1" fill="#192638" />
            <Circle cx="22" cy="14" r="1" fill="#192638" />
            <Path d="M16 17q2 2 4 0" stroke="#6E4032" fill="none" strokeWidth="1.2" />
          </>
        )}
        <Path fill={jacket} d="M6 11Q6 1 15 1Q25 1 26 11Z" />
        <Path fill="#152E43" d="M5 9Q15 7 27 9V12Q16 10 5 12Z" />
        <Path stroke="#E7BC78" strokeWidth="1.1" d="M6 9Q16 7 26 9" />
      </G>
    </Svg>
  );
});

// Listen only while the column is visible. A new bet or card doesn't change
// this primitive selector and therefore never animates or redraws a chair.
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
  far,
  friends,
  visible,
  showName,
  showGame,
  mine,
  preview,
}: {
  table: TableSummary;
  art: number;
  far: boolean;
  friends?: Friend[];
  visible: boolean;
  showName: boolean;
  showGame: boolean;
  mine: boolean;
  preview: (t: TableSummary) => void;
}) {
  const c = t.config;
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const seats = useChairs(t.id, visible);
  const open = Math.max(0, c.seats - (seats?.filter(Boolean).length ?? t.seated));
  const details = [
    showGame ? (c.game === 'PLO4' ? 'PLO' : 'Hold’em') : '',
    c.bombPot.enabled ? 'Bomb pots' : '',
    c.straddle ? 'Straddle' : '',
    c.ante ? formatCents(c.ante) + ' ante' : '',
    c.seats === 2 ? 'Heads-up' : '',
  ]
    .filter(Boolean)
    .join(' / ');
  const scale = art / 360;
  const size = Math.max(16, Math.min(34, art * (c.seats === 9 ? 0.135 : 0.155)));
  return (
    <Pressable
      testID={'table-card-' + t.id}
      accessibilityRole="button"
      accessibilityLabel={[
        'Preview ' + c.name,
        t.groupName,
        stakeLabel(c),
        gameName(t),
        details,
        availability({ ...t, seated: c.seats - open }),
        buyIn(t) + ' buy-in',
        mine ? 'Your seat' : '',
        friends?.map((f) => f.user.displayName).join(', '),
      ]
        .filter(Boolean)
        .join(', ')}
      onPressIn={({ nativeEvent: e }) => {
        pressStart.current = { x: e.pageX, y: e.pageY };
      }}
      onPress={({ nativeEvent: e }) => {
        const start = pressStart.current;
        pressStart.current = null;
        if (start && Math.hypot(e.pageX - start.x, e.pageY - start.y) > 12) return;
        preview(t);
      }}
      style={({ pressed }) => [styles.table, { opacity: pressed ? 0.74 : 1 }]}
    >
      <View style={{ width: art, height: art * 0.68 }}>
        <Image source={model(t, far)} style={StyleSheet.absoluteFill} contentFit="contain" />
        {seats?.map((id, i) => {
          if (!id || id === 'reserved') return null;
          const xy = chairs[c.seats]?.[i];
          if (!xy) return null;
          const [x, y] = xy;
          const friend = friends?.find((f) => f.user.id === id);
          const px = far ? 180 + (x - 180) * 0.94 : x;
          const py = (far ? y * 0.82 + 15 : y) - (y > 95 ? 12 : 0) + (y < 35 ? 5 : 0);
          return (
            <View
              key={i}
              style={{
                position: 'absolute',
                left: px * scale - size / 2,
                top: py * scale - size / 2,
                width: size,
                height: size,
              }}
            >
              {friend ? (
                <View style={styles.friend}>
                  <Avatar user={friend.user} size={size - 3} />
                </View>
              ) : (
                <Guest id={id} size={size} back={y > 95} flip={x > 180} />
              )}
            </View>
          );
        })}
        <View style={[styles.rail, { top: art * (far ? 0.441 : 0.468) - 10 }]}>
          <Text
            maxFontSizeMultiplier={1.1}
            style={[styles.open, { fontSize: art < 145 ? 10 : 11 }, open === 0 && !mine && styles.full]}
          >
            {mine ? 'Your seat' : open ? open + ' open' : 'Full'}
          </Text>
        </View>
      </View>
      {showName && (
        <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.15}>
          {c.name}
        </Text>
      )}
      {!!details && (
        <Text
          style={[styles.details, details.length > 20 && { fontSize: 10.5 }]}
          maxFontSizeMultiplier={1.12}
          adjustsFontSizeToFit
          numberOfLines={2}
        >
          {details}
        </Text>
      )}
    </Pressable>
  );
}
const styles = StyleSheet.create({
  table: { alignItems: 'center', justifyContent: 'center', width: '100%', paddingTop: 10 },
  rail: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  open: {
    backgroundColor: '#0E3143',
    color: '#F2FFF9',
    borderColor: '#B2D9CE',
    borderWidth: 1,
    overflow: 'hidden',
    borderRadius: 9,
    paddingHorizontal: 7,
    lineHeight: 17,
    fontWeight: '800',
  },
  full: { backgroundColor: '#425363', borderColor: '#8192A3' },
  friend: {
    borderColor: '#FFD178',
    borderWidth: 1.5,
    borderRadius: 40,
    backgroundColor: '#153049',
    shadowColor: '#F6BC47',
    shadowOpacity: 0.6,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 0 },
  },
  name: { fontWeight: '800', fontSize: 13, color: colors.text, maxWidth: '96%' },
  details: { textAlign: 'center', color: colors.text, fontWeight: '600', fontSize: 12, maxWidth: '96%' },
});
