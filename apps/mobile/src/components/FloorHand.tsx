import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Avatar } from '@/components/ui';
import { PlayingCard } from '@/components/PlayingCard';
import type { PublicTable } from '@/lib/lake';

// Centers of the chair backs in the transparent table renders, clockwise
// from the far left. Fractions of the full image, including its shadow.
const chairs: Record<number, number[][]> = {
  2: [
    [0.075, 0.35],
    [0.925, 0.35],
  ],
  6: [
    [0.336, 0.085],
    [0.664, 0.085],
    [0.925, 0.35],
    [0.696, 0.635],
    [0.304, 0.635],
    [0.075, 0.35],
  ],
  9: [
    [0.262, 0.093],
    [0.5, 0.068],
    [0.738, 0.093],
    [0.92, 0.28],
    [0.88, 0.5],
    [0.66, 0.65],
    [0.34, 0.65],
    [0.12, 0.5],
    [0.08, 0.28],
  ],
};

// A turn change should not redraw every player's SVG portrait.
const Face = memo(
  Avatar,
  (a, b) =>
    a.size === b.size &&
    a.user?.id === b.user?.id &&
    a.user?.look === b.user?.look &&
    a.user?.username === b.user?.username &&
    a.user?.displayName === b.user?.displayName,
);
const BoardCard = memo(PlayingCard);

export function FloorHand({
  data,
  width,
  count,
  omaha,
}: {
  data: PublicTable;
  width: number;
  count: number;
  omaha: boolean;
}) {
  const layout = chairs[count];
  if (!layout) return null;
  const { hand } = data;
  const diameter = Math.min(28, Math.round(width * (count === 9 ? 0.126 : 0.141)));
  const height = width * 0.68;
  const cardWidth = Math.floor(Math.min(18, width * ((hand?.boards.length ?? 0) > 1 ? 0.066 : 0.088)));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="floor-hand">
      {data.seats.map(({ seat, user }) => {
        const point = layout[seat];
        if (!user || !point) return null;
        const player = hand?.seats.find((p) => p.seat === seat);
        const dealt = player?.inHand && !player.folded && !hand?.winners;
        const turn = hand?.acting === seat && !hand.winners;
        return (
          <View
            key={seat}
            testID="floor-avatar"
            style={[
              styles.portrait,
              {
                width: diameter,
                height: diameter,
                borderRadius: diameter / 2,
                left: point[0] * width - diameter / 2,
                top: point[1] * height - diameter / 2,
                opacity: player?.folded && !hand?.winners ? 0.74 : 1,
              },
              turn && styles.turn,
            ]}
          >
            <Face user={user} size={diameter - 3} />
            {dealt && (
              <View style={styles.backs} testID="floor-card-backs">
                {(omaha ? [0, 1, 2, 3] : [0, 1]).map((i) => (
                  <View
                    key={i}
                    style={[
                      styles.back,
                      {
                        marginLeft: omaha ? -3 : -2,
                        transform: [{ rotate: (i - (omaha ? 1.5 : 0.5)) * 11 + 'deg' }],
                      },
                    ]}
                  />
                ))}
              </View>
            )}
          </View>
        );
      })}
      {hand && (
        <View style={[styles.boards, { top: height * 0.342 }]} testID="floor-board">
          {hand.boards.map((cards, index) => (
            <View key={index} style={styles.row}>
              {cards.map((card) => (
                <BoardCard key={card} card={card} width={cardWidth} />
              ))}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  portrait: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4FBFE',
    boxShadow: '0 1px 4px #031C35A0',
  },
  turn: { backgroundColor: '#FFD067', boxShadow: '0 0 5px 1px #FFBF39' },
  backs: { position: 'absolute', right: -2, bottom: -1, flexDirection: 'row' },
  back: {
    width: 5,
    height: 7,
    borderRadius: 1.1,
    borderWidth: 0.65,
    borderColor: '#E9FAFE',
    backgroundColor: '#165584',
  },
  boards: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  row: { flexDirection: 'row', gap: 1 },
});
