import { Pressable, StyleSheet, View } from 'react-native';
import type { HandHistory } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { Sheet } from '@/components/Sheet';
import { Bust, Row, Txt } from '@/components/ui';
import type { Moment, ReplayStreet } from '@/lib/replay';
import { STREET_LABEL, heroSeat } from '@/lib/replay';
import { colors, radius, space } from '@/theme';

const BETTING: readonly ReplayStreet[] = ['preflop', 'flop', 'turn', 'river'];
const WORD: Record<string, string> = {
  fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', allIn: 'All in',
  smallBlind: 'SB', bigBlind: 'BB', straddle: 'Straddle', ante: 'Ante',
};

function tone(action: string): { bg: string; text: string; border: string } {
  if (action === 'bet' || action === 'raise') return { bg: colors.positive, text: colors.bg, border: colors.positive };
  if (action === 'allIn') return { bg: colors.negative, text: colors.onNegative, border: colors.negative };
  if (action === 'call') return { bg: colors.surfaceRaised, text: colors.info, border: colors.info };
  if (action === 'fold') return { bg: 'transparent', text: colors.textFaint, border: colors.border };
  return { bg: colors.surfaceRaised, text: colors.textDim, border: colors.border };
}

interface Chip { seat: number; street: ReplayStreet; action: string; amount: number; moment: number }

/** Every blind and action of the hand, with the street it was on and the moment that shows it. */
function chips(hand: HandHistory, list: readonly Moment[]): Chip[] {
  const out: Chip[] = [];
  let street: ReplayStreet = 'preflop';
  hand.events.forEach((event, i) => {
    if (event.kind === 'street' && (event.street === 'flop' || event.street === 'turn' || event.street === 'river')) street = event.street;
    if ((event.kind === 'post' || event.kind === 'action') && event.seat !== undefined && event.action) {
      const moment = Math.max(0, list.findIndex((m) => m.end > i));
      out.push({ seat: event.seat, street, action: event.action, amount: event.amount ?? 0, moment });
    }
  });
  return out;
}

/**
 * The whole hand at a glance, in place of a list of lines: a grid with a row for each player and
 * a column for each street, every action a coloured chip in its square. Tap a chip to go to that
 * moment. Under it, how each player came out, as bars.
 */
export function Breakdown(props: {
  hand: HandHistory; moments: readonly Moment[]; index: number; visible: boolean;
  onClose: () => void; onSeek: (index: number) => void; footer?: React.ReactNode;
}) {
  const { hand } = props;
  const all = chips(hand, props.moments);
  const streets = BETTING.filter((street) => street === 'preflop' || props.moments.some((m) => m.street === street));
  const cardsOf = (street: ReplayStreet) => props.moments.find((m) => m.kind === 'street' && m.street === street)?.cards ?? [];
  const hero = heroSeat(hand);
  // The hand's owner first, then the rest in seat order.
  const players = [...hand.players].sort((a, b) => Number(b.seat === hero) - Number(a.seat === hero) || a.seat - b.seat);
  const biggest = Math.max(1, ...hand.players.map((p) => Math.abs(p.net)));
  const described = new Map(hand.events.filter((e) => e.kind === 'show').map((e) => [e.seat, e.text ?? '']));

  return (
    <Sheet visible={props.visible} title={`Hand #${hand.handNumber}`} onClose={props.onClose}>
      <View style={styles.grid} testID="replay-grid">
        <Row gap={0} style={styles.headRow}>
          <View style={styles.who} />
          {streets.map((street) => (
            <View key={street} style={styles.cell}>
              <Txt variant="tiny" tone="dim" style={styles.streetName}>{STREET_LABEL[street]}</Txt>
              <Row gap={1} style={{ minHeight: 24 }}>{cardsOf(street).map((card) => <PlayingCard key={card} card={card} width={16} />)}</Row>
            </View>
          ))}
        </Row>
        {players.map((p) => (
          <Row key={p.seat} gap={0} style={[styles.row, p.seat === hero && styles.heroRow]}>
            <View style={styles.who}>
              <Bust user={p.user} size={30} />
              <Txt variant="tiny" numberOfLines={1} style={{ maxWidth: 58, fontWeight: p.seat === hero ? '800' : '500' }}>{p.user.displayName}</Txt>
            </View>
            {streets.map((street) => (
              <View key={street} style={styles.cell}>
                {all.filter((c) => c.seat === p.seat && c.street === street).map((c, i) => {
                  const t = tone(c.action);
                  const current = props.moments[props.index]?.kind === 'action' && c.moment === props.index && c.seat === props.moments[props.index]?.seat;
                  return (
                    <Pressable key={i} accessibilityRole="button" testID={`grid-${p.seat}-${street}-${i}`}
                      accessibilityLabel={`${p.user.displayName}, ${STREET_LABEL[street]}: ${WORD[c.action] ?? c.action}${c.amount ? ` ${formatCents(c.amount)}` : ''}. Go to this moment.`}
                      onPress={() => props.onSeek(c.moment)}
                      style={[styles.chip, { backgroundColor: t.bg, borderColor: current ? colors.text : t.border }]}>
                      <Txt style={[styles.chipWord, { color: t.text }]} numberOfLines={1}>{WORD[c.action] ?? c.action}</Txt>
                      {c.amount > 0 ? <Txt style={[styles.chipAmount, { color: t.text }]} numberOfLines={1}>{formatCents(c.amount)}</Txt> : null}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </Row>
        ))}
      </View>

      <Txt variant="h3" style={{ marginTop: space.lg, marginBottom: space.sm }}>How it ended</Txt>
      {players.map((p) => (
        <View key={p.seat} style={styles.result} accessibilityLabel={`${p.user.displayName} ${formatCents(p.net, { sign: true })}`}>
          <Row between>
            <Row gap={space.sm} style={{ flex: 1 }}>
              <Bust user={p.user} size={30} expression={p.net > 0 ? 'happy' : p.net < 0 ? 'sad' : 'neutral'} />
              {p.cards ? <Row gap={2}>{p.cards.map((card) => <PlayingCard key={card} card={card} width={20} />)}</Row> : null}
              <Txt variant="small" tone="dim" numberOfLines={1} style={{ flex: 1 }}>{described.get(p.seat) || (p.cards ? '' : p.net === 0 ? 'Folded' : 'Cards not shown')}</Txt>
            </Row>
            <Txt tone={p.net > 0 ? 'positive' : p.net < 0 ? 'negative' : 'dim'} style={{ fontWeight: '800' }}>{formatCents(p.net, { sign: true })}</Txt>
          </Row>
          {/* Winnings grow to the right of the middle, losses to the left. */}
          <View style={styles.track}>
            <View style={styles.half}>{p.net < 0 ? <View style={{ width: `${(Math.abs(p.net) / biggest) * 100}%`, height: 6, borderRadius: 3, backgroundColor: colors.negative }} /> : null}</View>
            <View style={styles.middle} />
            <View style={[styles.half, { alignItems: 'flex-start' }]}>{p.net > 0 ? <View style={{ width: `${(p.net / biggest) * 100}%`, height: 6, borderRadius: 3, backgroundColor: colors.positive }} /> : null}</View>
          </View>
        </View>
      ))}

      {props.footer}

      <Txt variant="tiny" tone="faint" selectable style={{ marginTop: space.lg }}>
        Shuffle record. Published before the deal: {hand.fairness.deckCommitment}{hand.fairness.deckReveal ? `\nRevealed after: ${hand.fairness.deckReveal}` : ''}
      </Txt>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  headRow: { backgroundColor: colors.surfaceRaised, paddingVertical: 6, alignItems: 'flex-start' },
  row: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 6, alignItems: 'flex-start' },
  heroRow: { backgroundColor: colors.surfaceRaised },
  who: { width: 64, alignItems: 'center' },
  cell: { flex: 1, alignItems: 'center', gap: 3, paddingHorizontal: 2 },
  streetName: { fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  chip: { alignSelf: 'stretch', alignItems: 'center', borderRadius: 8, borderWidth: 1.5, paddingVertical: 2, paddingHorizontal: 2, minHeight: 22, justifyContent: 'center' },
  chipWord: { fontSize: 10, lineHeight: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  chipAmount: { fontSize: 12, lineHeight: 14, fontWeight: '800' },
  result: { paddingVertical: 6 },
  track: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  half: { flex: 1, alignItems: 'flex-end' },
  middle: { width: 2, height: 10, backgroundColor: colors.border, marginHorizontal: 2 },
});
