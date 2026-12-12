import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { HandSeatView, SeatView, TableView } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { Avatar } from '@/components/ui';
import { colors, font, radius } from '@/theme';

const PLATE_W = 92;
// Every seat plate is the same fixed size whatever it is showing, so nothing on the table shifts
// when an action label, a clock or a result comes and goes.
const PLATE_H = 68;
// Room for two rows of the smaller cards (a board run twice), kept even when one row or none is showing.
const BOARD_SLOT_H = 2 * Math.round(34 * 1.4) + 6;

/** Lets a newly dealt card settle in rather than pop. */
function Dealt(props: { children: ReactNode }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: 220, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [progress]);
  return (
    <Animated.View style={{ opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] }}>
      {props.children}
    </Animated.View>
  );
}

/** Seat positions on an oval, as percentages. Offset 0 is the bottom centre (the viewer). */
function position(offset: number, count: number, rx: number, ry: number): { x: number; y: number } {
  const angle = Math.PI / 2 + (2 * Math.PI * offset) / count;
  return { x: 50 + rx * Math.cos(angle), y: 50 + ry * Math.sin(angle) };
}

const ACTION_LABEL: Record<string, string> = {
  fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', allIn: 'All in',
  smallBlind: 'SB', bigBlind: 'BB', straddle: 'Straddle', ante: 'Ante',
};

export function Felt(props: {
  table: TableView;
  now: number;
  money: (cents: number) => string;
  onSeatPress: (seat: number) => void;
  emotes: { seat: number; emote: string; at: number }[];
}) {
  const { table, now, money } = props;
  const hand = table.hand;
  const count = table.seats.length;
  const mySeat = table.me?.seat ?? 0;
  const handSeat = (seat: number): HandSeatView | undefined => hand?.seats.find((s) => s.seat === seat);
  const boards = hand?.boards ?? [];
  const cardWidth = boards.length > 1 ? 34 : 42;
  const winnersBySeat = new Map<number, number>();
  hand?.winners?.forEach((w) => winnersBySeat.set(w.seat, (winnersBySeat.get(w.seat) ?? 0) + w.amount));

  return (
    <View style={styles.wrap}>
      <View style={styles.rail}>
        <View style={styles.felt}>
          {/* Three slots of fixed height (pot, board, notes), so the pot and the board never move. */}
          <View style={styles.center} pointerEvents="none">
            <View style={styles.potSlot}>
              {hand && hand.totalPot > 0 ? (
                <View style={styles.pot} accessibilityLabel={`Pot ${money(hand.totalPot)}`}>
                  <Text style={[font.small, { color: colors.table.pot, fontWeight: '800' }]}>Pot {money(hand.totalPot)}</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.boardSlot}>
              {boards.map((board, i) => (
                <View key={i} style={[styles.board, { width: 5 * cardWidth + 4 * 4, height: Math.round(cardWidth * 1.4) }]} accessibilityLabel={boards.length > 1 ? `Board ${i + 1}` : 'Board'}>
                  {board.map((card) => <Dealt key={`${hand?.handId}-${card}`}><PlayingCard card={card} width={cardWidth} /></Dealt>)}
                </View>
              ))}
              {!hand ? <Text style={[font.small, { color: colors.textDim, textAlign: 'center' }]}>Waiting for players…</Text> : null}
            </View>
            <View style={styles.noteSlot}>
              {hand?.isBombPot ? <Text style={[font.tiny, { color: colors.table.pot }]}>BOMB POT</Text> : null}
              {hand && hand.pots.length > 1 ? (
                <Text style={[font.tiny, { color: colors.textDim }]} numberOfLines={1}>
                  {hand.pots.map((p, i) => `${i === 0 ? 'Main' : `Side ${i}`} ${money(p.amount)}`).join(' · ')}
                </Text>
              ) : null}
            </View>
          </View>
        </View>
      </View>

      {table.seats.map((seat: SeatView) => {
        const offset = (seat.seat - mySeat + count) % count;
        const plate = position(offset, count, 41, 39);
        const chip = position(offset, count, 24, 24);
        const hs = handSeat(seat.seat);
        const acting = hand?.actingSeat === seat.seat;
        const isButton = hand?.buttonSeat === seat.seat;
        const won = winnersBySeat.get(seat.seat);
        const emote = props.emotes.filter((e) => e.seat === seat.seat && now - e.at < 3000).at(-1);
        const deadline = hand?.actionDeadline ?? null;
        const total = table.config.actionSeconds * 1000;
        const remaining = acting && deadline ? Math.max(0, deadline - now) : 0;
        const fraction = acting && deadline ? Math.min(1, remaining / total) : 0;

        if (!seat.user) {
          return (
            <Pressable
              key={seat.seat} testID={`seat-${seat.seat}`}
              accessibilityRole="button" accessibilityLabel={`Empty seat ${seat.seat + 1}`}
              disabled={table.me !== null}
              onPress={() => props.onSeatPress(seat.seat)}
              style={[styles.plate, styles.emptyPlate, { left: `${plate.x}%`, top: `${plate.y}%` }]}>
              <Text style={[font.small, { color: colors.textDim }]}>{table.me ? 'Empty' : 'Sit here'}</Text>
            </Pressable>
          );
        }

        return (
          <View key={seat.seat} style={StyleSheet.absoluteFill} pointerEvents="none">
            {hs && hs.bet > 0 ? (
              <View style={[styles.bet, { left: `${chip.x}%`, top: `${chip.y}%` }]}>
                <Text style={[font.tiny, { color: colors.text }]}>{money(hs.bet)}</Text>
              </View>
            ) : null}
            <View
              testID={`seat-${seat.seat}`}
              accessibilityLabel={`${seat.user.displayName}, stack ${money(seat.stack)}${acting ? ', to act' : ''}${hs?.folded ? ', folded' : ''}`}
              style={[
                styles.plate, { left: `${plate.x}%`, top: `${plate.y}%` },
                acting && { borderColor: colors.table.plateActive },
                (hs?.folded || seat.status === 'sittingOut' || seat.status === 'away') && { opacity: 0.55 },
              ]}>
              {hs?.inHand && !hs.folded && offset !== 0 ? (
                <View style={styles.seatCards}>
                  {(hs.cards ?? Array.from({ length: hs.hiddenCards }, () => null)).map((card, i) => (
                    <PlayingCard key={card ?? i} card={card} width={hs.cards ? 26 : 18} />
                  ))}
                </View>
              ) : null}
              <View style={styles.plateRow}>
                <Avatar user={seat.user} size={22} />
                <Text style={[font.tiny, { color: colors.text, flex: 1 }]} numberOfLines={1}>{seat.user.displayName}</Text>
                {isButton ? <View style={styles.dealer}><Text style={styles.dealerText}>D</Text></View> : null}
              </View>
              <Text style={[font.small, styles.plateLine, { color: won ? colors.positive : colors.table.pot, fontWeight: '700' }]} numberOfLines={1}>
                {won ? `+${money(won)}` : hs?.allIn ? 'All in' : seat.status === 'sittingOut' ? 'Sitting out' : seat.disconnected ? 'Reconnecting…' : money(seat.stack)}
              </Text>
              {/* Always present, even when empty, so the plate keeps its height. */}
              <Text style={[font.tiny, styles.plateNote, { color: colors.textDim }]} numberOfLines={1}>
                {hs?.handDescription ?? (hs?.lastAction && !won && hs.lastAction.type !== 'allIn' ? ACTION_LABEL[hs.lastAction.type] ?? hs.lastAction.type : '')}
              </Text>
              {acting ? (
                <View style={styles.timerTrack}>
                  <View style={[styles.timerFill, { width: `${fraction * 100}%`, backgroundColor: hand?.usingTimeBank ? colors.negative : colors.table.plateActive }]} />
                </View>
              ) : null}
              {emote ? <View style={styles.emote}><Text style={[font.small, { color: colors.onAccent, fontWeight: '800' }]}>{emote.emote}</Text></View> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, minHeight: 340 },
  rail: { position: 'absolute', left: '11%', right: '11%', top: '9%', bottom: '9%', borderRadius: 999, backgroundColor: colors.table.rail, padding: 10 },
  felt: { flex: 1, borderRadius: 999, backgroundColor: colors.table.felt, borderWidth: 3, borderColor: colors.table.feltEdge, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', gap: 6, paddingHorizontal: 8 },
  potSlot: { height: 28, alignItems: 'center', justifyContent: 'center' },
  boardSlot: { height: BOARD_SLOT_H, alignItems: 'center', justifyContent: 'center', gap: 6 },
  noteSlot: { height: 30, alignItems: 'center', justifyContent: 'flex-start', gap: 2 },
  pot: { backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 4 },
  board: { flexDirection: 'row', gap: 4 },
  plate: {
    position: 'absolute', width: PLATE_W, height: PLATE_H, marginLeft: -PLATE_W / 2, marginTop: -PLATE_H / 2,
    backgroundColor: colors.table.plate, borderRadius: radius.md, borderWidth: 2, borderColor: colors.border,
    paddingHorizontal: 6, paddingVertical: 4, alignItems: 'center', justifyContent: 'center',
  },
  emptyPlate: { borderStyle: 'dashed', backgroundColor: 'rgba(11,13,16,0.6)' },
  plateRow: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'stretch' },
  seatCards: { position: 'absolute', top: -22, flexDirection: 'row', gap: 2 },
  dealer: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.table.dealer, alignItems: 'center', justifyContent: 'center' },
  dealerText: { fontSize: 10, fontWeight: '900', color: colors.bg },
  bet: { position: 'absolute', marginLeft: -30, marginTop: -11, width: 60, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: colors.table.chip, alignItems: 'center', justifyContent: 'center' },
  plateLine: { height: 18, lineHeight: 18 },
  plateNote: { height: 14, lineHeight: 14 },
  // Drawn over the bottom edge of the plate rather than inside its flow, so it adds no height.
  timerTrack: { position: 'absolute', left: 6, right: 6, bottom: 2, height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  timerFill: { height: 4, borderRadius: 2 },
  emote: { position: 'absolute', top: -14, right: -8, backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
});
