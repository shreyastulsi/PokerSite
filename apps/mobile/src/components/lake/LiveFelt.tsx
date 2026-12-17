import { memo, useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { formatCents, type PublicUser } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { ChipIcon, TableArt } from '@/components/table/Art';
import { Arrive } from '@/components/table/Motion';
import { Avatar, Txt } from '@/components/ui';
import type { PublicTable } from '@/lib/lake';
import { colors } from '@/theme';

const tables = require('../../../assets/images/lake-tables.webp');
const Face = memo(Avatar);
const points: Record<number, number[][]> = {
  2: [[.16, .5], [.84, .5]],
  6: [[.35, .1], [.65, .1], [.84, .48], [.65, .88], [.35, .88], [.16, .48]],
  9: [[.28,.12],[.5,.08],[.72,.12],[.9,.42],[.83,.77],[.61,.91],[.39,.91],[.17,.77],[.1,.42]],
};

// One piece of table art per footprint. Seats and board always come from the socket.
function Surface({ count, width, height }: { count: number; width: number; height: number }) {
  if (count === 2) {
    // The full-size SVG has fixed-width rails. Draw at playing size so its
    // concentric rings keep positive radii even on a small phone.
    const scale = Math.min(1, height / 180);
    return (
      <View style={{ width, height, justifyContent: 'center', alignItems: 'center' }}>
        <View style={{ width: width / scale, height: height / scale, transform: [{ scale }] }}>
          <TableArt width={width / scale} height={height / scale} />
        </View>
      </View>
    );
  }
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <Image source={tables} contentFit="fill" style={{ width, height: height * 3.68, top: height * (count === 9 ? -2.445 : -.25) }} />
    </View>
  );
}

function Bet({ x, y, size, animate }: { x: number; y: number; size: number; animate: boolean }) {
  const [progress] = useState(() => new Animated.Value(animate ? 0 : 1));
  useEffect(() => {
    if (!animate) { progress.setValue(1); return; }
    const move = Animated.timing(progress, { toValue: 1, duration: 250, useNativeDriver: Platform.OS !== 'web' });
    move.start();
    return () => move.stop();
  }, [animate, progress]);
  const slide = (d: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [0, d * .36] });
  return (
    <Animated.View style={{ position: 'absolute', margin: -size / 2, transform: [{ translateX: slide(x) }, { translateY: slide(y) }] }}>
      <ChipIcon size={size} />
    </Animated.View>
  );
}

function Occupant({ user, size, friend }: { user: PublicUser | null; size: number; friend: boolean }) {
  if (user && friend) return <Face user={user} size={size} />;
  return <Txt center variant="tiny" style={{ fontSize: Math.min(14, size * .58) }}>{user ? user.displayName[0]?.toUpperCase() : '+'}</Txt>;
}

export function LiveFelt({ data, width, large, friends, animate, count, omaha }: {
  data: PublicTable | null; width: number; large?: boolean; friends: Set<string>; animate: boolean; count: number; omaha: boolean;
}) {
  const height = Math.round(width * (large ? .6 : .54));
  const hand = data?.hand;
  const cardSize = Math.floor(width * (large ? .078 : .069));
  const size = Math.round(width * (large ? .095 : .116));
  return (
    <View pointerEvents="none" style={{ width, height, alignSelf: 'center' }}>
      <View style={styles.shadow} />
      <Surface count={count} width={width} height={height} />
      {data?.seats.map((seat) => {
        const [x, y] = points[count]?.[seat.seat] ?? [.5 + .38 * Math.sin(2*Math.PI*seat.seat/count), .5 - .4 * Math.cos(2*Math.PI*seat.seat/count)];
        const player = hand?.seats.find((s) => s.seat === seat.seat);
        const turn = hand?.acting === seat.seat;
        const friend = !!seat.user && friends.has(seat.user.id);
        const win = hand?.winners?.some((w) => w.seat === seat.seat);
        const ring = turn || win ? colors.table.chip : friend ? colors.accent : colors.card.face;
        const d = friend || turn ? size + 4 : size;
        return (
          <View key={seat.seat} style={{ position: 'absolute', left: x * width, top: y * height }}>
            <View style={[styles.chair, { width: d, height: d, top: -d/2, left: -d/2, borderColor: ring, borderWidth: turn || win ? 3 : 1.5,
              opacity: player?.folded ? .7 : 1 }, turn && { boxShadow: '0 0 10px ' + colors.table.chip }]}>
              <Occupant user={seat.user} size={d - 3} friend={large || friend} />
            </View>
            {player?.inHand && !player.folded && !hand?.winners ? (
              <View style={{ position: 'absolute', flexDirection: 'row', left: d * .18, top: d * .1 }}>
                {(omaha ? [0,1,2,3] : [0,1]).map((i) => <View key={i} style={[styles.back, { marginLeft: omaha ? -2 : -1, transform: [{ rotate: (i - (omaha ? 1.5 : .5)) * 12 + 'deg' }] }]} />)}
              </View>
            ) : null}
            {player?.bet && !hand?.winners ? <Bet key={hand?.id + '-' + hand?.street + '-' + player.bet} animate={animate}
              x={(.5 - x) * width} y={(.5 - y) * height} size={large ? 13 : 8} /> : null}
          </View>
        );
      })}
      {hand ? <View style={styles.board}>
        {hand.boards.map((board, idx) => (
          <View key={idx} style={{ flexDirection: 'row', gap: 1 }}>
            {board.map((card) => animate
              ? <Arrive from="flip" key={hand.id + card}><PlayingCard card={card} width={cardSize} /></Arrive>
              : <PlayingCard key={card} card={card} width={cardSize} />)}
          </View>
        ))}
        {large || hand.boards.length === 1 ? <View style={styles.pot}>
          <Txt variant={large ? 'small' : 'tiny'} center style={{ color: colors.table.pot, fontSize: large ? 14 : 10, fontWeight: '800' }}>
            {large ? 'Pot ' : ''}{formatCents(hand.pot)}
          </Txt>
        </View> : null}
      </View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: { position: 'absolute', top: '28%', bottom: '9%', left: '15%', right: '15%', borderRadius: 100, backgroundColor: colors.overlay, boxShadow: '0 9px 15px ' + colors.overlay },
  chair: { position: 'absolute', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', borderRadius: 100, overflow: 'hidden' },
  back: { width: 6, height: 9, borderRadius: 1, backgroundColor: colors.card.back, borderWidth: 1, borderColor: colors.card.backEdge },
  board: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 2 },
  pot: { backgroundColor: colors.table.potPill, paddingHorizontal: 5, borderRadius: 7 },
});
